// Transport: one "Link" = one peer-to-peer mesh (a Trystero room) reached through one signalling
// strategy. net.js builds rooms and the lobby on top of links and never touches Trystero itself.
//
//   const link = await openLink('nostr', 'room-VAN-7K3Q', { params });   // loads the vendored bundle
//   link.id                                  our peer id in this mesh
//   link.peerIds()                           connected peers
//   link.onPeerJoin = (id) => {}             link.onPeerLeave = (id) => {}
//   link.onMessage = (type, data, from, reliable) => {}      JSON messages
//   link.onState = (dataView, from) => {}                    binary car-state packets
//   link.onError = (code, message) => {}                     'relay-failed' | 'room-full' | ...
//   link.send(type, data, to?)               reliable, ordered JSON (to: peer id, array of ids, or all)
//   link.sendUnreliable(type, data, to?)     JSON on the unreliable channel (reliable when not available)
//   link.sendState(uint8Array)               binary on the unreliable channel (reliable when not available)
//   link.ping(id) -> Promise<ms>             link.relayCounts() -> {open, total}
//   link.unreliableCount()                   peers that have the unreliable channel open
//   link.leave()
//
// Channels: Trystero gives every peer pair one reliable, ordered, encrypted data channel. For car
// state we add a second, pre-negotiated data channel on the same RTCPeerConnection that is unordered
// and never retransmits (a late car position is worthless). If that channel cannot be opened the
// packets fall back to the reliable one, so the game works either way.
//
// Everything received is size-checked and rate-limited per peer before it reaches net.js.
import { NET, turnServers } from './config.js';
import { RateLimit, STATE_BYTES } from './protocol.js';

const RAW_CHANNEL_ID = 200; // negotiated SCTP stream id (Trystero's own channel uses a low automatic id)
const RAW_LABEL = 'vansim-state';
const RAW_MAX_BUFFERED = 32 * 1024; // skip state packets while the channel is congested
const ACTION_MSG = 'm';
const ACTION_STATE = 's';
const MAX_TYPE_LEN = 24;

const modules = new Map(); // strategy -> Promise<module>

/** Dynamic import of the vendored Trystero bundle for a strategy (first network-related code to load). */
export function loadStrategy(strategy) {
  let p = modules.get(strategy);
  if (!p) {
    const rel = NET.bundles[strategy];
    if (!rel) return Promise.reject(new Error(`unknown strategy "${strategy}"`));
    p = import(new URL(rel, import.meta.url).href);
    p.catch(() => modules.delete(strategy)); // allow a retry after a failed download
    modules.set(strategy, p);
  }
  return p;
}

/** Open a link. Rejects when the bundle cannot be loaded or the room cannot be set up. */
export async function openLink(strategy, roomId, opts = {}) {
  const mod = await loadStrategy(strategy);
  const link = new Link(mod, strategy, roomId, opts);
  await link._open();
  return link;
}

export class Link {
  constructor(mod, strategy, roomId, opts) {
    this.mod = mod;
    this.strategy = strategy;
    this.roomId = roomId;
    this.opts = opts;
    this.id = null;
    this.closed = false;
    this.onPeerJoin = null;
    this.onPeerLeave = null;
    this.onMessage = null;
    this.onState = null;
    this.onError = null;
    this._peers = new Map(); // id -> { raw: RTCDataChannel|null, stateLimit, relLimit }
    this._room = null;
    this._msg = null;
    this._state = null;
    this.stats = { stateIn: 0, stateOut: 0, msgIn: 0, msgOut: 0, dropped: 0 };
  }

  async _open() {
    const turn = turnServers(this.opts.params);
    const config = {
      appId: NET.appId,
      identity: 'none', // throwaway id per tab: no storage, two tabs are two players
      maxReceiveBytes: NET.maxReliableBytes,
      rtcConfig: { iceServers: NET.iceServers },
      relayConfig: { warnOnRelayFailure: false },
    };
    const urls = NET.relays[this.strategy];
    if (Array.isArray(urls) && urls.length) config.relayConfig.urls = urls.slice();
    if (turn.length) config.turnConfig = turn;
    if (this.opts.maxUsers) config.maxUsers = this.opts.maxUsers;

    const room = this.mod.joinRoom(config, this.roomId);
    this._room = room;
    room.onError((err) => {
      if (this.closed) return;
      this.onError?.(String(err?.code || 'error'), String(err?.message || ''));
    });
    this._msg = room.makeAction(ACTION_MSG);
    this._state = room.makeAction(ACTION_STATE);
    this._msg.onMessage((data, ctx) => this._onReliable(data, ctx?.peerId));
    this._state.onMessage((data, ctx) => this._onBinary(data, ctx?.peerId));
    room.onPeerJoin((ctx) => this._onJoin(ctx?.peerId));
    room.onPeerLeave((ctx) => this._onLeave(ctx?.peerId));
    const self = await room.getSelf();
    this.id = self.peerId;
  }

  // ---- peers ----------------------------------------------------------------------------------
  peerIds() {
    return Array.from(this._peers.keys());
  }
  hasPeer(id) {
    return this._peers.has(id);
  }
  unreliableCount() {
    let n = 0;
    for (const p of this._peers.values()) if (p.raw && p.raw.readyState === 'open') n++;
    return n;
  }

  _onJoin(id) {
    if (this.closed || typeof id !== 'string' || this._peers.has(id)) return;
    const peer = {
      raw: null,
      stateLimit: new RateLimit(NET.maxStatePerSecond, NET.maxStatePerSecond),
      relLimit: new RateLimit(NET.maxReliablePerSecond, NET.maxReliablePerSecond * 2),
    };
    this._peers.set(id, peer);
    this._openRaw(id, peer);
    this.onPeerJoin?.(id);
  }

  _onLeave(id) {
    const peer = this._peers.get(id);
    if (!peer) return;
    this._peers.delete(id);
    try {
      peer.raw?.close();
    } catch {
      /* already closed */
    }
    if (!this.closed) this.onPeerLeave?.(id);
  }

  /** Second data channel on the peer connection: unordered, no retransmits. Both sides use the same id. */
  _openRaw(id, peer) {
    try {
      const pc = this._room.getPeers()?.[id]?.connection;
      if (!pc || typeof pc.createDataChannel !== 'function') return;
      const ch = pc.createDataChannel(RAW_LABEL, { negotiated: true, id: RAW_CHANNEL_ID, ordered: false, maxRetransmits: 0 });
      ch.binaryType = 'arraybuffer';
      ch.onmessage = (ev) => {
        if (typeof ev.data === 'string') this._onUnreliableText(ev.data, id);
        else if (ev.data instanceof ArrayBuffer) this._onBinary(ev.data, id);
      };
      ch.onerror = () => {}; // the reliable fallback takes over
      peer.raw = ch;
    } catch (err) {
      console.warn('[net] unreliable channel unavailable, using the reliable one:', err?.message);
    }
  }

  // ---- receive --------------------------------------------------------------------------------
  _onBinary(data, from) {
    const peer = this._peers.get(from);
    if (!peer) return;
    let dv;
    if (data instanceof ArrayBuffer) dv = new DataView(data);
    else if (ArrayBuffer.isView(data)) dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
    else return;
    if (dv.byteLength !== STATE_BYTES || !peer.stateLimit.take(performance.now())) {
      this.stats.dropped++;
      return;
    }
    this.stats.stateIn++;
    this.onState?.(dv, from);
  }

  _onUnreliableText(text, from) {
    const peer = this._peers.get(from);
    if (!peer || text.length > NET.maxUnreliableBytes) return;
    let env;
    try {
      env = JSON.parse(text);
    } catch {
      this.stats.dropped++;
      return;
    }
    this._dispatch(env, from, peer, false);
  }

  _onReliable(env, from) {
    const peer = this._peers.get(from);
    if (peer) this._dispatch(env, from, peer, true);
  }

  _dispatch(env, from, peer, reliable) {
    if (!Array.isArray(env) || env.length !== 2 || typeof env[0] !== 'string' || env[0].length === 0 ||
        env[0].length > MAX_TYPE_LEN || !peer.relLimit.take(performance.now())) {
      this.stats.dropped++;
      return;
    }
    this.stats.msgIn++;
    this.onMessage?.(env[0], env[1], from, reliable);
  }

  // ---- send -----------------------------------------------------------------------------------
  send(type, data, to) {
    if (this.closed || this._peers.size === 0) return;
    this.stats.msgOut++;
    const p = this._msg.send([type, data ?? null], to ? { target: to } : undefined);
    p?.catch?.(() => {}); // peer went away mid-send
  }

  sendUnreliable(type, data, to) {
    if (this.closed) return;
    let text;
    try {
      text = JSON.stringify([type, data ?? null]);
    } catch {
      return;
    }
    if (text.length > NET.maxUnreliableBytes) {
      this.send(type, data, to);
      return;
    }
    const targets = to ? (Array.isArray(to) ? to : [to]) : this.peerIds();
    for (const id of targets) {
      const peer = this._peers.get(id);
      if (!peer) continue;
      if (peer.raw && peer.raw.readyState === 'open') {
        try {
          peer.raw.send(text);
          this.stats.msgOut++;
          continue;
        } catch {
          /* fall through to reliable */
        }
      }
      this.send(type, data, id);
    }
  }

  /** Broadcast one binary state packet. */
  sendState(u8) {
    if (this.closed || this._peers.size === 0) return;
    let fallback = null;
    for (const [id, peer] of this._peers) {
      const ch = peer.raw;
      if (ch && ch.readyState === 'open') {
        if (ch.bufferedAmount < RAW_MAX_BUFFERED) {
          try {
            ch.send(u8);
          } catch {
            /* channel closing */
          }
        }
      } else {
        (fallback ??= []).push(id);
      }
    }
    if (fallback) {
      const p = this._state.send(u8.slice(), { target: fallback });
      p?.catch?.(() => {});
    }
    this.stats.stateOut++;
  }

  /** Round-trip time to a peer in milliseconds. */
  ping(id) {
    return this._room.ping(id);
  }

  /** Signalling sockets of this strategy: how many are open right now. */
  relayCounts() {
    let open = 0;
    let total = 0;
    try {
      const socks = this.mod.getRelaySockets();
      for (const url in socks) {
        total++;
        if (socks[url] && socks[url].readyState === 1) open++;
      }
    } catch {
      /* not available */
    }
    return { open, total };
  }

  async leave() {
    if (this.closed) return;
    this.closed = true;
    for (const peer of this._peers.values()) {
      try {
        peer.raw?.close();
      } catch {
        /* ignore */
      }
    }
    this._peers.clear();
    try {
      await this._room?.leave();
    } catch (err) {
      console.warn('[net] leave failed:', err?.message);
    }
  }
}
