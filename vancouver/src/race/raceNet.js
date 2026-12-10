// Multiplayer racing on the generic net API (ARCHITECTURE 6.3: net.send / net.on / net.isHost / net.time).
// Loaded by race.js as race.plugins.net.
//
//   plugin.active()                 true while we are in a room with at least one other player
//   plugin.hostStart(routeId, opts) host only: invite everybody, ready check (20 s), synchronised start
//
// Protocol (JSON, reliable unless noted; every payload is validated on receipt):
//   raceInvite  host -> all   {route, laps, speedClass}          toast + automatic 'raceReady'
//   raceReady   peer -> host  {}                                 (peers in a menu or without the route stay out)
//   raceGo      host -> all   {at, route, laps, speedClass, grid:[peerId per slot]}   countdown hits 0 at net.time() == at
//   raceProg    peer -> all   {u, lap}            4 Hz, unreliable: metres raced (unwrapped) and lap
//   raceFin     peer -> all   {time, bestLap}
//   raceResults host -> all   {results:[{id, name, time, pos}]}   when all have finished or 45 s after the winner
//   raceAbort   host -> all   {}
// Every client simulates only its own car. Remote players appear in race.racers with isRemote and
// vehicle = their net Player (pos, yaw, speed; the visible car is net's avatar). AI opponents are
// disabled in multiplayer races. Late joiners are not part of a running race: they free-roam.
const READY_TIMEOUT = 20; // s
const START_DELAY = 7; // s between raceGo and the green light (teleport + world streaming)
const RESULTS_TIMEOUT = 45; // s after the first finisher
const PROG_INTERVAL = 0.25;

const num = (v, lo, hi, def) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : def);

export function create(game, race) {
  const offs = [];
  let bound = null; // the net system our handlers are attached to
  let pending = null; // host: {cfg, ready:Set, t}
  let live = null; // running net race: {host, ids:[], firstFinish: time|null, sent:false}
  let progT = 0;
  const net = () => game.systems.net;
  const ui = () => game.systems.ui;
  const toast = (text, kind = 'info') => game.events.emit('toast', { text, kind, ms: 4000 });
  const nameOf = (id) => (id === net()?.id ? net().name : net()?.players?.get(id)?.name) || 'Player';

  function bind() {
    const n = net();
    if (!n?.on || bound === n) return;
    bound = n;
    offs.push(
      n.on('raceInvite', onInvite), n.on('raceReady', onReady), n.on('raceGo', onGo), n.on('raceProg', onProg),
      n.on('raceFin', onFin), n.on('raceResults', onResults), n.on('raceAbort', onAbort));
  }
  offs.push(game.events.on('booted', bind), game.events.on('netState', bind));
  offs.push(game.events.on('netPlayerLeft', ({ id }) => {
    if (pending) pending.ready.delete(id);
    if (!live) return;
    const i = race.racers.findIndex((r) => r.id === id);
    if (i >= 0) race.racers.splice(i, 1);
    live.ids = live.ids.filter((x) => x !== id);
  }));

  const active = () => {
    const n = net();
    return !!n && n.state === 'online' && n.players && n.players.size > 0;
  };

  function hostStart(routeId, opts = {}) {
    const n = net();
    bind();
    if (!active() || !n.isHost) return false;
    const route = race.routeById(routeId);
    if (!route) return false;
    const cfg = { route: routeId, laps: num(opts.laps, 1, 9, route.type === 'circuit' ? route.laps : 1), speedClass: String(opts.speedClass || 'sport') };
    pending = { cfg, ready: new Set(), t: 0 };
    n.send('raceInvite', cfg);
    toast(`Race invitation sent: ${route.name}. Waiting for players...`);
    return true;
  }

  function go() {
    const n = net();
    const p = pending;
    pending = null;
    if (!p || !n || !n.isHost) return;
    const grid = [...p.ready].filter((id) => n.players.has(id));
    // the host starts last: guests get the front rows
    grid.push(n.id);
    const msg = { ...p.cfg, at: n.time() + START_DELAY, grid: grid.slice(0, 8) };
    n.send('raceGo', msg);
    onGo(msg, n.id);
  }

  function onInvite(d, from) {
    const n = net();
    if (!n || from !== n.hostId || !d || typeof d.route !== 'string') return;
    const route = race.routeById(d.route);
    if (!route || route.available === false) {
      toast(`${nameOf(from)} starts a race on a route this build does not have`, 'bad');
      return;
    }
    if (race.state !== 'idle' || game.mode === 'menu') return; // busy: stay out of this one
    toast(`${nameOf(from)} starts a race: ${route.name}. To the grid!`, 'good');
    n.send('raceReady', {}, { to: from });
  }
  function onReady(d, from) {
    if (pending && net()?.isHost && net().players.has(from)) pending.ready.add(from);
  }

  function onGo(d, from) {
    const n = net();
    if (!n || from !== n.hostId || !d || typeof d.route !== 'string' || !Array.isArray(d.grid)) return;
    const route = race.routeById(d.route);
    const slot = d.grid.indexOf(n.id);
    if (!route || slot < 0 || route.available === false) return; // not on the grid: free roam / spectate
    if (race.state !== 'idle') race.abort();
    ui()?.closeAll?.();
    const remote = [];
    d.grid.forEach((id, i) => {
      if (id === n.id || typeof id !== 'string') return;
      const pl = n.players.get(id);
      if (pl) remote.push({ id, name: pl.name, vehicle: pl, slot: i });
    });
    live = { host: from, ids: d.grid.filter((id) => typeof id === 'string'), firstFinish: null, sent: false };
    progT = 0;
    race.start(d.route, {
      laps: num(d.laps, 1, 9, undefined), speedClass: typeof d.speedClass === 'string' ? d.speedClass : 'sport',
      aiCount: 0, remote, slot, goAt: num(d.at, 0, 1e12, n.time() + START_DELAY), skipIntro: true, net: true,
    });
  }

  function onProg(d, from) {
    if (!live || !d) return;
    const r = race.racers.find((x) => x.id === from && x.isRemote);
    if (!r || r.finished) return;
    const total = (race.geom?.length || 0) * race.laps;
    r.u = num(d.u, -200, total + 200, r.u);
    r.s = Math.max(0, r.u);
    r.lap = num(d.lap, 1, race.laps, r.lap);
  }
  function onFin(d, from) {
    if (!live || !d) return;
    const r = race.racers.find((x) => x.id === from && x.isRemote);
    if (!r || r.finished) return;
    r.finished = true;
    r.time = num(d.time, 1, 36000, race.time);
    r.bestLap = num(d.bestLap, 0.5, 36000, Infinity);
    r.u = (race.geom?.length || 0) * race.laps;
    if (live.firstFinish == null) live.firstFinish = race.time;
  }
  function onResults(d, from) {
    const n = net();
    if (!live || !n || from !== live.host || !d || !Array.isArray(d.results)) return;
    const list = d.results.slice(0, 8).filter((r) => r && typeof r.id === 'string').map((r, i) => ({
      id: r.id, name: String(r.name || nameOf(r.id)).slice(0, 16), time: num(r.time, 0, 36000, 0), pos: i + 1,
      isPlayer: r.id === n.id, isRemote: r.id !== n.id, estimated: !!r.dnf, finished: !r.dnf, bestLap: null, car: '',
    }));
    const mine = list.find((r) => r.isPlayer);
    if (!mine || !race.route) return;
    const base = race.results || { routeId: race.route.id, routeName: race.route.name, reward: 0, laps: race.laps, lapTimes: [], bestLap: null, time: mine.time };
    ui()?.close?.('raceResults');
    setTimeout(() => ui()?.open?.('raceResults', { ...base, results: list, pos: mine.pos, of: list.length, net: true, cup: null }), 160);
  }
  function onAbort(d, from) {
    if (live && from === live.host && race.state !== 'idle') {
      toast('The host ended the race');
      race.abort();
    }
  }

  function hostResults() {
    const n = net();
    if (!live || live.sent || !n?.isHost) return;
    live.sent = true;
    const total = (race.geom?.length || 1) * race.laps;
    const rows = race.racers.map((r) => ({ id: r.isPlayer ? n.id : r.id, name: r.isPlayer ? n.name : r.name, time: r.finished ? r.time : race.time * (total / Math.max(1, r.u)), dnf: !r.finished }));
    rows.sort((a, b) => (a.dnf !== b.dnf ? (a.dnf ? 1 : -1) : a.time - b.time));
    const msg = { results: rows };
    n.send('raceResults', msg);
    onResults(msg, n.id);
  }

  return {
    active,
    hostStart,
    get pending() {
      return !!pending;
    },
    /** Called every frame by race.js while a race is on; the ready check runs from the idle tick below. */
    update(dt) {
      const n = net();
      const me = race.playerRacer;
      if (!live || !n || !me) return;
      if (race.state === 'racing' || race.state === 'finished') {
        progT -= dt;
        if (progT <= 0 && !me.finished) {
          progT = PROG_INTERVAL;
          n.send('raceProg', { u: Math.round(me.u * 10) / 10, lap: me.lap }, { reliable: false });
        }
        if (me.finished && !live.finSent) {
          live.finSent = true;
          if (live.firstFinish == null) live.firstFinish = race.time;
          n.send('raceFin', { time: me.time, bestLap: Number.isFinite(me.bestLap) ? me.bestLap : null });
        }
        if (n.isHost && !live.sent) {
          const all = race.racers.every((r) => r.finished);
          if (all || (live.firstFinish != null && race.time - live.firstFinish > RESULTS_TIMEOUT)) hostResults();
        }
      }
    },
    onState(state, prev) {
      if (state === 'idle') {
        if (live && net()?.isHost && prev !== 'finished' && !live.sent) net().send('raceAbort', {});
        live = null;
      }
    },
    /** Ready check clock (race.js calls this from its own update even while idle). */
    idleTick(dt) {
      bind();
      if (!pending) return;
      pending.t += dt;
      const n = net();
      if (!n || !n.isHost || n.state !== 'online') {
        pending = null;
        return;
      }
      if ((pending.ready.size >= n.players.size && pending.t > 0.6) || pending.t > READY_TIMEOUT) go();
    },
    dispose() {
      for (const off of offs) if (typeof off === 'function') off();
      offs.length = 0;
    },
  };
}
