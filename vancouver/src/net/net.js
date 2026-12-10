// System 'net': peer-to-peer multiplayer rooms (ARCHITECTURE sections 6.2, 6.3 and 7).
// Idle (no code loaded, no sockets) until the player opens, joins or browses rooms.
//
// Public surface (details and wire formats: docs/contracts/net.md)
//   net.state 'offline' | 'connecting' | 'online' | 'error'      net.status  friendly one-line text
//   net.isHost, net.hostId, net.id, net.name, net.room {code, name, isPublic, max, mode}, net.strategy
//   net.players : Map<id, {id, name, carId, color, ping, pos, quat, vel, speed, car, visible}>   (remote only)
//   net.vehicles : []           remote cars as dynamic obstacles, registered once in game.world.dynamic
//   net.rooms : []              last public room list (while browsing)
//   net.createRoom({name, isPublic, maxPlayers}) -> Promise<code>      net.joinRoom(codeOrLink) -> Promise
//   net.leave()    net.browse(on)    net.setName(name)    net.inviteLink()
//   net.send(type, data, {to, reliable})    net.on(type, fn(data, fromId)) -> unsubscribe
//   net.sendChat(text)    net.sendEmote('horn')    net.time() -> seconds on the shared room clock
//   net.localPose               optional override of what is sent as "my car" (tests, spectator tools)
// Events: netState, netPlayers, netPlayerJoined, netPlayerLeft, netChat, netRooms (6.2) + netHorn, netEmote.
//
// Model: full mesh, no server. Every client owns its car and sends it ~15 Hz; remote cars are
// rendered ~120 ms in the past (interp.js) and are kinematic obstacles locally. One peer is the
// 'host' for arbitration (room creator; on leave the lowest remaining peer id takes over).
import * as THREE from 'three';
import { NET } from './config.js';
import { openLink } from './transport.js';
import {
  PROTOCOL_VERSION, STATE_BYTES, FLAG, makeCode, normalizeCode, CODE_RE, sanitizeText, sanitizeCarId,
  sanitizeColor, clampInt, clampNum, readVec, RateLimit, makeState, packState, unpackState,
} from './protocol.js';
import { SnapshotBuffer, Smoother, MODE, makePose } from './interp.js';
import { RemoteAvatar, loadCarLib } from './remotePlayers.js';

const TICK_MS = 500;
const HOST_MISSING_MS = 4000; // host unreachable for this long -> elect a new one
const BUMP_DEDUPE_MS = 350; // a collision both sides saw is applied once
const REBUILD_MIN_MS = 500; // remote car model changes are rate limited
const GHOST_START_M = 3.5; // a remote car that appears this close to ours (same spawn point) does not collide ...
const GHOST_CLEAR_M = 6; // ... until the two cars are this far apart
const CLOCK_FAST_SAMPLES = 5;
const ROOM_MODES = new Set(['roam', 'race']);

const ERRORS = {
  'bad-code': 'That room code does not look right. Codes look like VAN-7K3Q.',
  relay: 'Cannot reach the matchmaking relays. Check your internet connection (some networks block them).',
  'not-found': 'No answer from that room. Check the code; the room may have closed, or your network blocks the direct player-to-player link this game uses (no relay server).',
  full: 'That room is full.',
  load: 'The multiplayer module could not be loaded.',
  cancelled: 'Cancelled.',
};

function netError(code, message) {
  const err = new Error(message || ERRORS[code] || code);
  err.code = code;
  return err;
}

const roomIdOf = (code) => 'room-' + code;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function create(game) {
  return new NetSystem(game);
}

class NetSystem {
  constructor(game) {
    this.game = game;
    this.state = 'offline';
    this.status = '';
    this.error = null;
    this.isHost = false;
    this.hostId = null;
    this.id = null;
    this.name = '';
    this.room = null;
    this.strategy = null;
    this.players = new Map();
    this.vehicles = [];
    this.rooms = [];
    this.localPose = null;

    this._link = null;
    this._lib = { buildCar: null, getCar: null, CARS: null };
    this._session = 0; // bumped by leave(): cancels asynchronous flows of older sessions
    this._cancelJoin = null;
    this._admitted = false;
    this._epoch = 0;
    this._hostMissingSince = 0;
    this._handlers = new Map();
    this._offs = [];

    // own state
    this._out = makeState();
    this._outBytes = new Uint8Array(STATE_BYTES);
    this._outView = new DataView(this._outBytes.buffer);
    this._in = makeState();
    this._seq = 0;
    this._sendAcc = 0;
    this._hornOn = false;
    this._fallbackYaw = 0;
    this._carIndex = 255;
    this._carIdSent = '';
    this._chatOut = new RateLimit(2, 4);

    // shared clock (ms added to performance.now() to get the host's clock)
    this._clockOffset = 0;
    this._clockSamples = 0;
    this._clockBestRtt = Infinity;
    this._clockNext = 0;

    // lobby
    this._browsing = false;
    this._lobby = new Map(); // strategy -> { link: Link|null, closed: bool }
    this._listed = new Map(); // code -> { code, name, players, max, mode, seen, from }
    this._announceNext = 0;
    this._roomsDirty = false;

    // housekeeping
    this._ticker = 0;
    this._tickN = 0;
    this._rate = { t: 0, out: 0, in: 0, hzOut: 0, hzIn: 0 };
    this._tick = this._tick.bind(this);
    this._onPageHide = () => this._goodbye();
  }

  // ================================================================================================
  // system lifecycle
  // ================================================================================================
  init(game) {
    game.settings.define('netShowNames', true); // name tags above remote cars
    game.settings.define('netNameAsked', false); // the player chose / confirmed a name once
    game.world.dynamic.push(this.vehicles);
    const ev = game.events;
    this._offs.push(
      ev.on('horn', (p) => {
        this._hornOn = !!p?.on;
      }),
      ev.on('carChanged', () => this._announceCar()),
      ev.on('booted', () => this._onBooted()),
    );
    window.addEventListener('pagehide', this._onPageHide);
  }

  _onBooted() {
    import('../ui/screens/lobby.js')
      .then((m) => m.install(this.game, this))
      .catch((err) => console.warn('[net] lobby screen unavailable:', err?.message));
    const code = this.game.params.get('room');
    if (code) {
      this.joinRoom(code).catch((err) => console.warn('[net] ?room= join failed:', err.message));
    }
  }

  update(dt) {
    if (this.state !== 'online' || !this._link) return;
    const now = performance.now();
    const interval = 1 / NET.sendHz;
    this._sendAcc += dt;
    if (this._sendAcc >= interval) {
      this._sendAcc = Math.min(this._sendAcc - interval, interval);
      this._sendState(now);
    }
    for (const pl of this.players.values()) this._updatePlayer(pl, now, dt);
  }

  lateUpdate() {
    if (this.players.size === 0) return;
    const show = this.game.settings.get('netShowNames') !== false;
    const cam = this.game.camera;
    for (const pl of this.players.values()) if (pl.visible) pl.avatar.updateTag(cam, show);
  }

  dispose() {
    this._goodbye();
    this.leave();
    this.browse(false);
    for (const off of this._offs) off();
    this._offs.length = 0;
    window.removeEventListener('pagehide', this._onPageHide);
    const dyn = this.game.world.dynamic;
    const i = dyn.indexOf(this.vehicles);
    if (i >= 0) dyn.splice(i, 1);
  }

  stats() {
    const r = this._link?.relayCounts();
    return {
      state: this.state,
      room: this.room?.code ?? null,
      strategy: this.strategy,
      host: this.isHost,
      players: this.players.size + (this.state === 'online' ? 1 : 0),
      hzOut: this._rate.hzOut,
      hzIn: this._rate.hzIn,
      unreliable: this._link ? `${this._link.unreliableCount()}/${this._link.peerIds().length}` : null,
      relays: r ? `${r.open}/${r.total}` : null,
      listed: this.rooms.length,
    };
  }

  // ================================================================================================
  // rooms
  // ================================================================================================
  /** Open a new room and become its host. Resolves with the room code. */
  async createRoom({ name, isPublic = true, maxPlayers } = {}) {
    await this.leave();
    const session = this._session;
    this._setState('connecting', 'Opening your room…');
    try {
      this.name = await this._ensureName();
      this._lib = await loadCarLib();
      this._check(session);
      const code = makeCode();
      const room = {
        code,
        name: sanitizeText(name ?? '', NET.roomNameMax) || `${this.name}'s room`.slice(0, NET.roomNameMax),
        isPublic: !!isPublic,
        max: clampInt(maxPlayers, 2, NET.maxPlayers, NET.defaultMaxPlayers),
        mode: this._roomMode(),
      };
      let link = null;
      let failure = netError('relay');
      for (const strategy of NET.strategies) {
        try {
          link = await this._openWithRelay(strategy, roomIdOf(code), session);
          break;
        } catch (err) {
          if (err.code === 'cancelled') throw err;
          failure = err;
          console.warn(`[net] ${strategy} signalling unavailable: ${err.message}`);
        }
      }
      if (!link) throw failure;
      this._admitted = true;
      this._adopt(link, room);
      this.hostId = link.id;
      this._epoch = 1;
      this.isHost = true;
      this._clockOffset = 0;
      this._setState('online', `Room ${code} is open. Share the code or the invite link.`);
      this._toast(`Room ${code} is open`, 'good');
      this._emitPlayers();
      this._syncLobby();
      return code;
    } catch (err) {
      this._fail(err, session);
      throw err;
    }
  }

  /** Join a room by code ("VAN-7K3Q", "7k3q") or invite link. Resolves when we are in. */
  async joinRoom(input) {
    const code = normalizeCode(String(input ?? ''));
    if (!code) {
      const err = netError('bad-code');
      if (this.state !== 'online') this._fail(err, this._session);
      throw err;
    }
    if (this.state === 'online' && this.room?.code === code) return;
    await this.leave();
    const session = this._session;
    this._setState('connecting', `Looking for room ${code}…`);
    try {
      this.name = await this._ensureName();
      this._lib = await loadCarLib();
      this._check(session);
      const { link, losers } = await this._findRoom(code, session);
      for (const l of losers) l.leave();
      this._check(session, link);
      this._admitted = true;
      this._adopt(link, { code, name: code, isPublic: false, max: NET.maxPlayers, mode: 'roam' });
      this._clockSamples = 0;
      this._clockBestRtt = Infinity;
      this._clockNext = 0;
      // tell everyone we are in and ask for their details (the members answered a candidate so far)
      link.send('_hello', this._hello(true));
      for (const [from, data] of link._pendingHellos ?? []) this._onHello(data, from);
      link._pendingHellos = null;
      this._setState('online', `Connected to ${this.room.name}.`);
      this._toast(`Joined ${this.room.name}`, 'good');
      this._emitPlayers();
    } catch (err) {
      this._fail(err, session);
      throw err;
    }
  }

  /** Leave the room (no-op when offline). Always ends in state 'offline'. */
  async leave() {
    this._session++;
    this._cancelJoin?.();
    this._cancelJoin = null;
    const link = this._link;
    this._link = null;
    if (link) {
      link.send('_bye', null);
      setTimeout(() => link.leave(), 120); // give the goodbye a moment to leave the buffer
    }
    for (const pl of this.players.values()) pl.avatar.dispose();
    const had = this.players.size > 0;
    this.players.clear();
    this.vehicles.length = 0;
    this.room = null;
    this.isHost = false;
    this.hostId = null;
    this.id = null;
    this.strategy = null;
    this._admitted = false;
    this._epoch = 0;
    this.error = null;
    if (this.state !== 'offline') this._setState('offline', '');
    if (had) this._emitPlayers();
    this._syncLobby();
    this._syncTicker();
  }

  /** Start / stop receiving the public room list ('netRooms' events, net.rooms). */
  browse(on) {
    this._browsing = !!on;
    if (!on) {
      this._listed.clear();
      this.rooms = [];
    }
    this._syncLobby();
    this._syncTicker();
    if (on) this._emitRooms();
  }

  inviteLink(code = this.room?.code) {
    if (!code) return '';
    return `${location.origin}${location.pathname}?room=${encodeURIComponent(code)}`;
  }

  /** Change the player name (sanitised, persisted in settings / profile, announced to the room). */
  setName(value) {
    const name = sanitizeText(String(value ?? ''), NET.nameMax);
    if (!name) return this.name;
    this.name = name;
    const g = this.game;
    g.settings.set('playerName', name);
    try {
      if (g.profile && 'name' in g.profile && g.profile.name !== name) {
        g.profile.name = name;
        g.profile.save?.();
      }
    } catch {
      /* profile is optional */
    }
    this.name = this.storedName() || name; // the profile may have cleaned it further
    if (this.state === 'online') {
      this._link?.send('_hello', this._hello(false));
      this._emitPlayers();
    }
    return this.name;
  }

  /** Stored player name or '' (never prompts). */
  storedName() {
    const g = this.game;
    return sanitizeText(String(g.profile?.name ?? ''), NET.nameMax) || sanitizeText(String(g.settings.get('playerName') ?? ''), NET.nameMax);
  }

  /** The player has seen / edited the name field: do not ask again with a prompt. */
  markNameAsked() {
    if (!this.game.settings.get('netNameAsked')) this.game.settings.set('netNameAsked', true);
  }

  /**
   * Name used in rooms. The first time a room is entered without the player ever having been asked
   * (deep link, or a profile that only has a generated default) the ui system prompts for one.
   */
  async _ensureName() {
    const stored = this.storedName();
    const suggestion = stored || 'Driver ' + (100 + Math.floor(Math.random() * 900));
    const ui = this.game.systems.ui;
    let name = stored;
    if (!this.game.settings.get('netNameAsked') && typeof ui?.prompt === 'function') {
      try {
        const answer = await ui.prompt('Choose your driver name. Other players in the room will see it.', suggestion, { title: 'Driver name', maxLength: NET.nameMax });
        name = sanitizeText(String(answer ?? ''), NET.nameMax) || stored;
      } catch {
        name = stored;
      }
    }
    this.markNameAsked();
    if (name && name === stored) return (this.name = name);
    return this.setName(name || suggestion);
  }

  _roomMode() {
    return this.game.mode === 'race' ? 'race' : 'roam';
  }

  _check(session, link) {
    if (session !== this._session) {
      link?.leave();
      throw netError('cancelled');
    }
  }

  /** Open a link and wait until at least one signalling relay is connected. */
  async _openWithRelay(strategy, roomId, session) {
    let link;
    try {
      link = await openLink(strategy, roomId, { params: this.game.params, maxUsers: NET.maxPlayers });
    } catch (err) {
      throw netError('load', `${ERRORS.load} (${err?.message})`);
    }
    const end = performance.now() + NET.relayTimeoutMs;
    for (;;) {
      this._check(session, link);
      if (link.relayCounts().open > 0) return link;
      if (performance.now() > end) {
        link.leave();
        throw netError('relay');
      }
      await sleep(100);
    }
  }

  /**
   * Look for the room on every signalling strategy at once; the first link on which a member of
   * the room greets us wins. Resolves {link, losers}.
   */
  _findRoom(code, session) {
    return new Promise((resolve, reject) => {
      const links = [];
      let pending = NET.strategies.length;
      let done = false;
      let timer = 0;
      let poll = 0;
      const finish = (err, winner) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        clearInterval(poll);
        this._cancelJoin = null;
        if (err) {
          for (const l of links) l.leave();
          reject(err);
        } else {
          resolve({ link: winner, losers: links.filter((l) => l !== winner) });
        }
      };
      this._cancelJoin = () => finish(netError('cancelled'));
      const relayOpen = () => links.some((l) => l.relayCounts().open > 0);

      for (const strategy of NET.strategies) {
        openLink(strategy, roomIdOf(code), { params: this.game.params, maxUsers: NET.maxPlayers }).then(
          (link) => {
            pending--;
            if (done || session !== this._session) {
              link.leave();
              return;
            }
            links.push(link);
            link._pendingHellos = [];
            link.onPeerJoin = (id) => link.send('_hello', this._hello(true), id);
            link.onMessage = (type, data, from) => {
              if (type !== '_hello') return;
              const h = readHello(data);
              if (!h || !h.in) return;
              link._pendingHellos.push([from, data]);
              if (done) return;
              if (h.room && h.count >= h.room.max) finish(netError('full', `That room is full (${h.count}/${h.room.max}).`));
              else finish(null, link);
            };
            link.onError = (errCode) => {
              if (errCode === 'room-full') finish(netError('full'));
            };
            for (const id of link.peerIds()) link.onPeerJoin(id);
          },
          (err) => {
            pending--;
            console.warn(`[net] ${strategy} unavailable: ${err?.message}`);
            if (pending === 0 && links.length === 0) finish(netError('load', `${ERRORS.load} (${err?.message})`));
          },
        );
      }
      poll = setInterval(() => {
        if (done || this.state !== 'connecting') return;
        this._setStatus(relayOpen() ? `Relays reached. Knocking on ${code}…` : 'Contacting the matchmaking relays…');
      }, 700);
      timer = setTimeout(() => finish(netError(relayOpen() ? 'not-found' : 'relay')), NET.joinTimeoutMs);
    });
  }

  _adopt(link, room) {
    this._link = link;
    this.id = link.id;
    this.strategy = link.strategy;
    this.room = room;
    this._carIdSent = this._localCarId();
    this._carIndex = this._lookupCarIndex(this._carIdSent);
    this._seq = 0;
    this._sendAcc = 0;
    link.onPeerJoin = (id) => link.send('_hello', this._hello(true), id);
    link.onPeerLeave = (id) => this._removePlayer(id);
    link.onMessage = (type, data, from) => this._onMessage(type, data, from);
    link.onState = (dv, from) => this._onState(dv, from);
    link.onError = (code, message) => this._onLinkError(code, message);
    this._syncTicker();
  }

  _fail(err, session) {
    if (session !== this._session) return; // superseded by a newer create/join/leave
    this._session++;
    this._cancelJoin?.();
    const link = this._link;
    this._link = null;
    link?.leave();
    this.room = null;
    this.isHost = false;
    this.hostId = null;
    this._admitted = false;
    if (err?.code === 'cancelled') {
      this._setState('offline', '');
    } else {
      this.error = { code: err?.code || 'error', message: err?.message || 'Connection failed.' };
      this._setState('error', this.error.message);
      this._toast(this.error.message, 'bad');
    }
    this._syncLobby();
    this._syncTicker();
  }

  _onLinkError(code, message) {
    if (code === 'relay-failed') {
      this._setStatus('Lost contact with the matchmaking relays. Players already here stay connected; new ones may not find the room.');
    } else if (code === 'peer-connect-failed') {
      this._toast('A player could not connect to you (strict firewall or NAT on one side).', 'bad');
    } else if (code !== 'room-full') {
      console.warn(`[net] link error ${code}: ${message}`);
    }
  }

  /** Best effort goodbye when the page is closed, so peers do not wait for a timeout. */
  _goodbye() {
    try {
      this._link?.send('_bye', null);
    } catch {
      /* closing anyway */
    }
  }

  // ================================================================================================
  // membership, host, clock
  // ================================================================================================
  _hello(want) {
    const r = this.room;
    return {
      v: PROTOCOL_VERSION,
      in: this._admitted,
      want: !!want,
      name: this.name,
      car: this._localCarId(),
      color: this._localColor(),
      h: this.hostId,
      e: this._epoch,
      n: this.players.size + 1,
      room: r && this._admitted ? { name: r.name, pub: r.isPublic, max: r.max, mode: r.mode } : null,
    };
  }

  _onHello(data, from) {
    const h = readHello(data);
    if (!h || !this._link) return;
    if (h.in) {
      this._claimHost(h.host, h.epoch);
      if (h.room && (from === this.hostId || this.room.name === this.room.code)) {
        const r = this.room;
        if (r.name !== h.room.name || r.max !== h.room.max || r.isPublic !== h.room.isPublic || r.mode !== h.room.mode) {
          Object.assign(r, h.room);
          this._setStatus(`Connected to ${r.name}.`);
        }
      }
      this._upsertPlayer(from, h);
    }
    if (h.want && this._admitted) this._link.send('_hello', this._hello(false), from);
  }

  _upsertPlayer(id, h) {
    let pl = this.players.get(id);
    if (!pl) {
      const avatar = new RemoteAvatar(this.game, this._lib);
      pl = {
        id,
        name: h.name,
        carId: h.carId,
        color: h.color,
        ping: 0,
        pos: new THREE.Vector3(),
        quat: new THREE.Quaternion(),
        vel: new THREE.Vector3(),
        yaw: 0,
        speed: 0,
        car: null,
        visible: false,
        ghost: false, // appeared inside our car: no collisions until the two have separated
        horn: false,
        avatar,
        buf: new SnapshotBuffer({
          delayMs: NET.interpDelayMs, maxExtrapolateMs: NET.maxExtrapolateMs, staleMs: NET.staleMs, snapDistance: NET.snapDistance,
        }),
        smooth: new Smoother({ snapDistance: NET.snapDistance }),
        pose: makePose(),
        carIndex: 255,
        lastRebuild: 0,
        lastLocalHit: -1e9,
        lastRemoteBump: -1e9,
        chatLimit: new RateLimit(NET.maxChatPerSecond, NET.maxChatPerSecond * 2),
        bumpLimit: new RateLimit(NET.maxBumpPerSecond, NET.maxBumpPerSecond),
      };
      avatar.item.id = id;
      avatar.item.onHit = (impulse, point) => this._onLocalHit(pl, impulse, point);
      avatar.setName(pl.name);
      avatar.setCar(pl.carId, pl.color);
      pl.car = avatar.car;
      this.players.set(id, pl);
      this.game.events.emit('netPlayerJoined', { id, name: pl.name }); // the HUD / lobby chat feed announce it
      this._emitPlayers();
      if (this.isHost) this._announceNext = 0; // refresh the lobby entry
      return pl;
    }
    let changed = false;
    if (pl.name !== h.name) {
      pl.name = h.name;
      pl.avatar.setName(h.name);
      changed = true;
    }
    if (pl.carId !== h.carId || pl.color !== h.color) {
      pl.carId = h.carId;
      pl.color = h.color;
      pl.avatar.setCar(pl.carId, pl.color);
      pl.car = pl.avatar.car;
      changed = true;
    }
    if (changed) this._emitPlayers();
    return pl;
  }

  _removePlayer(id) {
    const pl = this.players.get(id);
    if (!pl) return;
    this.players.delete(id);
    const i = this.vehicles.indexOf(pl.avatar.item);
    if (i >= 0) this.vehicles.splice(i, 1);
    pl.avatar.dispose();
    this.game.events.emit('netPlayerLeft', { id, name: pl.name });
    if (id === this.hostId) this._elect();
    this._emitPlayers();
    if (this.isHost) this._announceNext = 0;
  }

  /** Accept another peer's view of who the host is: higher epoch wins, then the lower id. */
  _claimHost(host, epoch) {
    if (!host || !this._link) return;
    if (epoch > this._epoch || (epoch === this._epoch && (this.hostId === null || host < this.hostId))) {
      this._epoch = epoch;
      this._setHost(host);
    }
  }

  /** The host left (or never showed up): the lowest peer id among those present takes over. */
  _elect() {
    let best = this.id;
    for (const id of this.players.keys()) if (id < best) best = id;
    this._epoch++;
    this._setHost(best);
    this._link?.send('_t', { h: this.hostId, e: this._epoch });
  }

  _setHost(id) {
    if (id === this.hostId) return;
    const was = this.isHost;
    this.hostId = id;
    this.isHost = id === this.id;
    this._hostMissingSince = 0;
    this._clockSamples = 0; // re-sync against the new host (our current offset stays until then)
    this._clockBestRtt = Infinity;
    this._clockNext = 0;
    if (this.state === 'online') {
      if (this.isHost && !was) this._toast('You are now the host', 'info');
      this._emitState();
      this._emitPlayers();
      this._syncLobby();
    }
  }

  /** Seconds on the room clock shared by all players (the host's clock). Only differences matter. */
  time() {
    return (performance.now() + this._clockOffset) / 1000;
  }

  _onClockReply(data) {
    const now = performance.now();
    const t = clampNum(data?.t, 0, 1e12, NaN);
    const hostMs = clampNum(data?.h, -1e12, 1e12, NaN);
    if (!(t <= now) || Number.isNaN(hostMs)) return;
    const rtt = now - t;
    if (rtt > 3000) return;
    this._clockSamples++;
    // trust the sample with the smallest round trip; let the bound relax slowly so drift is followed
    if (rtt <= this._clockBestRtt) {
      this._clockBestRtt = rtt;
      this._clockOffset = hostMs + rtt / 2 - now;
    } else {
      this._clockBestRtt += 2;
    }
  }

  // ================================================================================================
  // messages
  // ================================================================================================
  /** Send an application message to the room (or to `to`: a player id or an array of ids). */
  send(type, data, opts) {
    if (this.state !== 'online' || !this._link) return false;
    if (typeof type !== 'string' || !type || type[0] === '_' || type.length > 24) {
      console.warn('[net] send: invalid message type', type);
      return false;
    }
    if (opts?.reliable === false) this._link.sendUnreliable(type, data, opts?.to);
    else this._link.send(type, data, opts?.to);
    return true;
  }

  /** Subscribe to application messages of a type. Returns an unsubscribe function. */
  on(type, fn) {
    let set = this._handlers.get(type);
    if (!set) this._handlers.set(type, (set = new Set()));
    set.add(fn);
    return () => set.delete(fn);
  }

  sendChat(text) {
    const clean = sanitizeText(String(text ?? ''), NET.chatMax);
    if (!clean || this.state !== 'online' || !this._chatOut.take(performance.now())) return false;
    this._link.send('_chat', { text: clean });
    this.game.events.emit('netChat', { id: this.id, name: this.name, text: clean, self: true });
    return true;
  }

  sendEmote(kind = 'horn') {
    if (kind !== 'horn' || this.state !== 'online' || !this._chatOut.take(performance.now())) return false;
    this._link.send('_emote', { k: kind });
    return true;
  }

  _onMessage(type, data, from) {
    if (type === '_hello') {
      this._onHello(data, from);
      return;
    }
    const pl = this.players.get(from);
    if (!pl) return; // only members of the room may talk
    const now = performance.now();
    switch (type) {
      case '_t':
        if (data && typeof data.h === 'string' && data.h.length <= 64) this._claimHost(data.h, clampInt(data.e, 0, 1e9, 0));
        break;
      case '_cs':
        if (this.isHost) this._link.send('_cr', { t: clampNum(data?.t, 0, 1e12, 0), h: now + this._clockOffset }, from);
        break;
      case '_cr':
        if (from === this.hostId) this._onClockReply(data);
        break;
      case '_chat': {
        const text = sanitizeText(data?.text, NET.chatMax);
        if (text && pl.chatLimit.take(now)) this.game.events.emit('netChat', { id: from, name: pl.name, text });
        break;
      }
      case '_emote':
        if (data?.k === 'horn' && pl.chatLimit.take(now)) {
          this.game.events.emit('netEmote', { id: from, name: pl.name, kind: 'horn', x: pl.pos.x, y: pl.pos.y, z: pl.pos.z });
        }
        break;
      case '_bump':
        if (pl.bumpLimit.take(now)) this._onRemoteBump(pl, data, now);
        break;
      case '_bye':
        this._removePlayer(from);
        break;
      default: {
        if (type[0] === '_') return;
        const set = this._handlers.get(type);
        if (!set) return;
        for (const fn of set) {
          try {
            fn(data, from);
          } catch (err) {
            console.error(`[net] handler for "${type}" threw`, err);
          }
        }
      }
    }
  }

  // ================================================================================================
  // car state
  // ================================================================================================
  /** Our car id / paint: net.localPose may override the player system (tests, spectators). */
  _localCarId() {
    return sanitizeCarId(this.localPose?.carId ?? this.game.player?.carId ?? '');
  }

  _localColor() {
    return sanitizeColor(this.localPose?.color ?? this.game.player?.color);
  }

  /** Tell the room which car we drive now (the state packets only carry a roster index + colour). */
  _announceCar() {
    this._carIdSent = this._localCarId();
    this._carIndex = this._lookupCarIndex(this._carIdSent);
    if (this.state === 'online') this._link?.send('_hello', this._hello(false));
  }

  _lookupCarIndex(id = this._localCarId()) {
    const list = this._lib.CARS;
    if (!id || !list) return 255;
    const i = list.findIndex((c) => c?.id === id);
    return i >= 0 && i < 255 ? i : 255;
  }

  /** Fill `s` with the local car (or the camera focus when there is no player car). */
  _readLocal(s) {
    const g = this.game;
    const src = this.localPose || g.player?.vehicle;
    let flags = 0;
    if (src && src.pos && src.quat) {
      s.px = src.pos.x; s.py = src.pos.y; s.pz = src.pos.z;
      s.qx = src.quat.x; s.qy = src.quat.y; s.qz = src.quat.z; s.qw = src.quat.w;
      const v = src.vel;
      s.vx = v?.x ?? 0; s.vy = v?.y ?? 0; s.vz = v?.z ?? 0;
      const w = src.angVel;
      s.wx = w?.x ?? 0; s.wy = w?.y ?? 0; s.wz = w?.z ?? 0;
      s.steer = clampNum(src.steer, -1, 1, 0);
      if (src.throttle > 0.1) flags |= FLAG.THROTTLE;
      if (src.brake > 0.1) flags |= FLAG.BRAKE;
      if (src.handbrake > 0.5 || (src.handbrake === undefined && g.input.held('handbrake'))) flags |= FLAG.HANDBRAKE;
      if (src.gear < 0 || (src.speed < -0.5 && src.throttle > 0.1)) flags |= FLAG.REVERSE;
      if (src.boosting === true) flags |= FLAG.BOOST;
      if (src.onGround === false) flags |= FLAG.AIRBORNE;
    } else {
      const f = g.focus;
      const fv = g.focusVel;
      if (Math.hypot(fv.x, fv.z) > 0.5) this._fallbackYaw = Math.atan2(fv.x, -fv.z);
      s.px = f.x; s.py = g.world.heightAt(f.x, f.z); s.pz = f.z;
      s.qx = 0; s.qy = Math.sin(-this._fallbackYaw / 2); s.qz = 0; s.qw = Math.cos(-this._fallbackYaw / 2);
      s.vx = fv.x; s.vy = 0; s.vz = fv.z;
      s.wx = s.wy = s.wz = 0;
      s.steer = 0;
    }
    const p = g.player;
    const lights = p?.headlights ?? p?.lightsOn ?? (g.systems.sky?.night ?? 0) > 0.45;
    if (lights === true) flags |= FLAG.LIGHTS;
    if (this._hornOn) flags |= FLAG.HORN;
    s.flags = flags;
    if (this._localCarId() !== this._carIdSent) this._announceCar(); // changed without a carChanged event
    s.car = this._carIndex;
    s.color = this._localColor();
    return Number.isFinite(s.px + s.py + s.pz + s.qx + s.qy + s.qz + s.qw + s.vx + s.vy + s.vz + s.wx + s.wy + s.wz);
  }

  _sendState(now) {
    const s = this._out;
    if (this._link.peerIds().length === 0 || !this._readLocal(s)) return;
    this._seq = (this._seq + 1) & 0xffff;
    s.seq = this._seq;
    s.t = Math.floor(now) >>> 0;
    packState(this._outView, s);
    this._link.sendState(this._outBytes);
    this._rate.out++;
  }

  _onState(dv, from) {
    const pl = this.players.get(from);
    if (!pl || !unpackState(dv, this._in)) return;
    if (pl.buf.push(this._in, performance.now())) this._rate.in++;
  }

  _updatePlayer(pl, now, dt) {
    const pose = pl.pose;
    const mode = pl.buf.sample(now, pose);
    const show = mode === MODE.INTERP || mode === MODE.EXTRAP;
    if (show !== pl.visible) {
      pl.visible = show;
      pl.avatar.setVisible(show);
      // two players at the same spawn point would start inside each other and be thrown apart by both games:
      // such a car stays out of the collision list until the two have driven apart
      pl.ghost = show && this._localDistance(pose.px, pose.pz) < GHOST_START_M;
      const i = this.vehicles.indexOf(pl.avatar.item);
      if (show && i < 0 && !pl.ghost) this.vehicles.push(pl.avatar.item);
      if (!show && i >= 0) this.vehicles.splice(i, 1);
      pl.smooth.reset();
    }
    if (!show) return;
    if (pl.ghost && this._localDistance(pose.px, pose.pz) > GHOST_CLEAR_M) {
      pl.ghost = false;
      if (this.vehicles.indexOf(pl.avatar.item) < 0) this.vehicles.push(pl.avatar.item);
    }
    if ((pose.car !== pl.carIndex || pose.color !== pl.color) && now - pl.lastRebuild > REBUILD_MIN_MS) {
      pl.lastRebuild = now;
      pl.carIndex = pose.car;
      const id = this._lib.CARS?.[pose.car]?.id;
      if (id) pl.carId = id;
      pl.color = pose.color;
      pl.avatar.setCar(pl.carId, pl.color);
      pl.car = pl.avatar.car;
      this._emitPlayers();
    }
    pl.smooth.apply(pose, dt);
    pl.avatar.update(pose, dt);
    const it = pl.avatar.item;
    pl.pos.copy(it.pos);
    pl.quat.copy(it.quat);
    pl.vel.copy(it.vel);
    pl.yaw = it.yaw;
    pl.speed = it.speed;
    const horn = (pose.flags & FLAG.HORN) !== 0;
    if (horn !== pl.horn) {
      pl.horn = horn;
      this.game.events.emit('netHorn', { id: pl.id, name: pl.name, on: horn, x: it.pos.x, y: it.pos.y, z: it.pos.z });
    }
  }

  // ---- collisions ------------------------------------------------------------------------------
  /** Horizontal distance from our own car to a point (Infinity when we have no car). */
  _localDistance(x, z) {
    const me = this.localPose?.pos ?? this.game.player?.vehicle?.pos;
    return me ? Math.hypot(me.x - x, me.z - z) : Infinity;
  }

  /** The local player's collision code hit a remote car (dynamic obstacle onHit). */
  _onLocalHit(pl, impulse, point) {
    const now = performance.now();
    pl.lastLocalHit = now;
    if (!this._link || now - pl.lastRemoteBump < BUMP_DEDUPE_MS) return;
    if (!impulse || !Number.isFinite(impulse.x + impulse.y + impulse.z)) return;
    // the impulse must push the other car away from ours, whatever sign convention the caller used
    const me = this.localPose?.pos ?? this.game.player?.vehicle?.pos ?? this.game.focus;
    const away = (pl.pos.x - me.x) * impulse.x + (pl.pos.z - me.z) * impulse.z;
    const k = away < 0 ? -1 : 1;
    const pt = point && Number.isFinite(point.x + point.y + point.z) ? point : pl.pos;
    this._link.send('_bump', { i: [impulse.x * k, impulse.y * k, impulse.z * k], p: [pt.x, pt.y, pt.z] }, pl.id);
  }

  /** Another player's game says it hit us. Apply it unless we already reacted to the same contact. */
  _onRemoteBump(pl, data, now) {
    const i = readVec(data?.i, 3, NET.maxBumpImpulse);
    const p = readVec(data?.p, 3, 40000);
    if (!i || !p) return;
    if (now - pl.lastLocalHit < BUMP_DEDUPE_MS) return;
    pl.lastRemoteBump = now;
    const v = this.game.player?.vehicle;
    if (!v?.pos) return;
    const mag = Math.hypot(i[0], i[1], i[2]);
    if (mag > NET.maxBumpImpulse) {
      const k = NET.maxBumpImpulse / mag;
      i[0] *= k; i[1] *= k; i[2] *= k;
    }
    // the contact point must be on our car, not somewhere convenient for a cheater
    if (Math.hypot(p[0] - v.pos.x, p[1] - v.pos.y, p[2] - v.pos.z) > 6) {
      p[0] = v.pos.x; p[1] = v.pos.y; p[2] = v.pos.z;
    }
    try {
      v.applyImpulse?.(_v1.set(i[0], i[1], i[2]), _v2.set(p[0], p[1], p[2]));
    } catch (err) {
      console.warn('[net] applyImpulse failed:', err?.message);
    }
    const mass = v.spec?.mass > 100 ? v.spec.mass : 1400;
    this.game.events.emit('collision', {
      impulse: Math.min(mag, NET.maxBumpImpulse), speed: Math.min(mag, NET.maxBumpImpulse) / mass, other: 'player', x: p[0], y: p[1], z: p[2],
    });
  }

  // ================================================================================================
  // lobby (public room list)
  // ================================================================================================
  /** Open / close lobby links so that they match what we currently need. */
  _syncLobby() {
    const want = new Set();
    if (this._browsing) for (const s of NET.strategies) want.add(s);
    if (this.state === 'online' && this.isHost && this.room?.isPublic && this.strategy) want.add(this.strategy);
    for (const [strategy, entry] of this._lobby) {
      if (want.has(strategy)) continue;
      entry.closed = true;
      entry.link?.leave();
      this._lobby.delete(strategy);
    }
    for (const strategy of want) {
      if (this._lobby.has(strategy)) continue;
      const entry = { link: null, closed: false };
      this._lobby.set(strategy, entry);
      openLink(strategy, NET.lobbyRoom, { params: this.game.params }).then(
        (link) => {
          if (entry.closed) {
            link.leave();
            return;
          }
          entry.link = link;
          link.onPeerJoin = (id) => this._announce(link, id);
          link.onPeerLeave = (id) => this._unlist(id);
          link.onMessage = (type, data, from) => {
            if (type === 'ann') this._onAnnounce(data, from);
          };
          for (const id of link.peerIds()) this._announce(link, id);
        },
        (err) => {
          if (this._lobby.get(strategy) === entry) this._lobby.delete(strategy);
          console.warn(`[net] lobby on ${strategy} unavailable: ${err?.message}`);
        },
      );
    }
    this._syncTicker();
  }

  /** Tell the lobby (or one newcomer in it) about our public room. */
  _announce(link, to) {
    const r = this.room;
    if (this.state !== 'online' || !this.isHost || !r?.isPublic || link.strategy !== this.strategy) return;
    r.mode = this._roomMode();
    link.send('ann', { code: r.code, name: r.name, players: this.players.size + 1, max: r.max, mode: r.mode }, to);
  }

  _onAnnounce(data, from) {
    if (!this._browsing || !data || typeof data !== 'object') return;
    const code = typeof data.code === 'string' && CODE_RE.test(data.code) ? data.code : null;
    if (!code || code === this.room?.code) return;
    const name = sanitizeText(data.name, NET.roomNameMax) || code;
    const max = clampInt(data.max, 2, NET.maxPlayers, NET.maxPlayers);
    const players = clampInt(data.players, 1, max, 1);
    const mode = ROOM_MODES.has(data.mode) ? data.mode : 'roam';
    // one room per announcing peer: a new code from the same peer replaces its old entry
    for (const [c, r] of this._listed) if (r.from === from && c !== code) this._listed.delete(c);
    const old = this._listed.get(code);
    if (!old && this._listed.size >= NET.maxListedRooms) return;
    if (!old || old.name !== name || old.players !== players || old.max !== max || old.mode !== mode) this._roomsDirty = true;
    this._listed.set(code, { code, name, players, max, mode, seen: performance.now(), from });
    if (this._roomsDirty) this._emitRooms();
  }

  _unlist(peerId) {
    let changed = false;
    for (const [c, r] of this._listed) {
      if (r.from === peerId) {
        this._listed.delete(c);
        changed = true;
      }
    }
    if (changed) this._emitRooms();
  }

  _emitRooms() {
    this._roomsDirty = false;
    this.rooms = Array.from(this._listed.values(), (r) => ({ code: r.code, name: r.name, players: r.players, max: r.max, mode: r.mode }))
      .sort((a, b) => b.players - a.players || a.name.localeCompare(b.name));
    this.game.events.emit('netRooms', { rooms: this.rooms });
  }

  // ================================================================================================
  // periodic work (a timer, so it also runs while the tab is in the background)
  // ================================================================================================
  _syncTicker() {
    const need = this.state === 'online' || this.state === 'connecting' || this._lobby.size > 0;
    if (need && !this._ticker) this._ticker = setInterval(this._tick, TICK_MS);
    if (!need && this._ticker) {
      clearInterval(this._ticker);
      this._ticker = 0;
    }
  }

  _tick() {
    const now = performance.now();
    this._tickN++;

    // public room list: drop entries that stopped announcing
    if (this._listed.size) {
      let changed = false;
      for (const [code, r] of this._listed) {
        if (now - r.seen > NET.roomExpiryMs) {
          this._listed.delete(code);
          changed = true;
        }
      }
      if (changed) this._emitRooms();
    }

    const link = this._link;
    if (this.state !== 'online' || !link) return;

    // keep our public room listed
    if (this.isHost && this.room.isPublic && now >= this._announceNext) {
      this._announceNext = now + NET.announceEveryMs;
      const lobby = this._lobby.get(this.strategy)?.link;
      if (lobby) this._announce(lobby);
    }

    // host gossip + liveness
    if (this._tickN % Math.round(NET.tickEveryMs / TICK_MS) === 0) {
      if (this.players.size) link.send('_t', { h: this.hostId, e: this._epoch });
      if (this.hostId !== this.id && !this.players.has(this.hostId)) {
        if (!this._hostMissingSince) this._hostMissingSince = now;
        else if (now - this._hostMissingSince > HOST_MISSING_MS) this._elect();
      } else {
        this._hostMissingSince = 0;
      }
    }

    // shared clock
    if (!this.isHost && this.players.has(this.hostId) && now >= this._clockNext) {
      this._clockNext = now + (this._clockSamples < CLOCK_FAST_SAMPLES ? NET.clockSyncFastMs : NET.clockSyncSlowMs);
      link.send('_cs', { t: now }, this.hostId);
    }

    // pings
    if (this._tickN % Math.round(NET.pingEveryMs / TICK_MS) === 0 && this.players.size) {
      const session = this._session;
      const jobs = [];
      for (const pl of this.players.values()) {
        jobs.push(
          link.ping(pl.id).then(
            (ms) => {
              if (Number.isFinite(ms)) pl.ping = Math.max(0, Math.round(ms));
            },
            () => {},
          ),
        );
      }
      Promise.all(jobs).then(() => {
        if (session === this._session) this._emitPlayers();
      });
    }

    // rates for window.__stats
    const r = this._rate;
    if (now - r.t >= 1000) {
      const sec = (now - r.t) / 1000;
      r.hzOut = r.t ? Math.round((r.out / sec) * 10) / 10 : 0;
      r.hzIn = r.t ? Math.round((r.in / sec / Math.max(1, this.players.size)) * 10) / 10 : 0;
      r.out = 0;
      r.in = 0;
      r.t = now;
    }
  }

  // ================================================================================================
  // events
  // ================================================================================================
  _setState(state, status) {
    this.state = state;
    if (state !== 'error') this.error = null;
    this.status = status ?? '';
    this._emitState();
    this._syncTicker();
  }

  _setStatus(status) {
    if (status === this.status) return;
    this.status = status;
    this._emitState();
  }

  _emitState() {
    this.game.events.emit('netState', {
      state: this.state,
      room: this.room ? { ...this.room } : null,
      isHost: this.isHost,
      error: this.state === 'error' ? this.error?.message : undefined,
      errorCode: this.state === 'error' ? this.error?.code : undefined,
      status: this.status,
      strategy: this.strategy,
    });
  }

  /** Player list for UIs: ourselves first, then the others in join order. */
  playerList() {
    const list = [];
    if (this.state === 'online') {
      // ping null = not applicable (ourselves): lists show no number for it
      list.push({ id: this.id, name: this.name, carId: this._localCarId(), color: this._localColor(), ping: null, self: true, host: this.isHost });
    }
    for (const pl of this.players.values()) {
      list.push({ id: pl.id, name: pl.name, carId: pl.carId, color: pl.color, ping: pl.ping, self: false, host: pl.id === this.hostId });
    }
    return list;
  }

  _emitPlayers() {
    this.game.events.emit('netPlayers', { players: this.playerList() });
  }

  _toast(text, kind) {
    this.game.events.emit('toast', { text, kind });
  }
}

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();

/** Validate a '_hello' message. Returns a clean object or null. */
function readHello(d) {
  if (!d || typeof d !== 'object' || d.v !== PROTOCOL_VERSION) return null;
  const name = sanitizeText(d.name, NET.nameMax);
  if (!name) return null;
  let room = null;
  if (d.room && typeof d.room === 'object') {
    room = {
      name: sanitizeText(d.room.name, NET.roomNameMax) || 'Room',
      isPublic: d.room.pub === true,
      max: clampInt(d.room.max, 2, NET.maxPlayers, NET.maxPlayers),
      mode: ROOM_MODES.has(d.room.mode) ? d.room.mode : 'roam',
    };
  }
  return {
    in: d.in === true,
    want: d.want === true,
    name,
    carId: sanitizeCarId(d.car),
    color: sanitizeColor(d.color),
    host: typeof d.h === 'string' && d.h.length > 0 && d.h.length <= 64 ? d.h : null,
    epoch: clampInt(d.e, 0, 1e9, 0),
    count: clampInt(d.n, 1, 64, 1),
    room,
  };
}
