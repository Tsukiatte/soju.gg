// Multiplayer configuration: everything tunable about the network layer lives in this one object
// (signalling relays / trackers, STUN / TURN, rates, limits). Nothing here opens a connection.
//
// Signalling = how two browsers find each other before WebRTC takes over. We have no server, so we
// use the public infrastructure Trystero (vendor/trystero-*.js) knows how to talk to:
//   'nostr'    public Nostr relays      (default: 5/5 relays reachable, peers met in ~0.6-2 s when measured)
//   'torrent'  WebTorrent trackers      (fallback: 3/3 trackers reachable, same timings)
// Game data never touches these servers: once two peers have met, everything flows over an
// encrypted WebRTC data channel between the two browsers.

export const NET = {
  /** Namespaces our rooms on the public relays. Bump the suffix when the wire protocol changes. */
  appId: 'vancouver-sim.net.v1',

  /** Signalling strategies in order of preference. The first is the default, the rest are fallbacks. */
  strategies: ['nostr', 'torrent'],

  /** Vendored single-file ESM bundle per strategy (relative to this file). */
  bundles: {
    nostr: '../../vendor/trystero-nostr.js',
    torrent: '../../vendor/trystero-torrent.js',
  },

  /**
   * Relay / tracker lists. All listed URLs are used at once (redundancy). Set a list to null to let
   * the library pick from its own built-in defaults. Measured reachable on 2026-12-10.
   */
  relays: {
    nostr: [
      'wss://relay.primal.net',
      'wss://relay.ditto.pub',
      'wss://relay.minibolt.info',
      'wss://relay.guggero.org',
      'wss://relay.fundstr.me',
    ],
    torrent: [
      'wss://tracker.webtorrent.dev',
      'wss://tracker.openwebtorrent.com',
      'wss://open.ftorrent.com',
    ],
  },

  /** Public STUN servers (address discovery only, no traffic is relayed through them). */
  iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }],

  /**
   * Optional TURN relay for players behind symmetric NAT / strict firewalls. None by default
   * (there is no free public TURN): such players simply cannot connect. Provide one here as
   *   [{ urls: 'turn:host:3478', username: 'u', credential: 'p' }]
   * or per session with the URL parameter  ?turn=turn:host:3478,user,pass
   */
  turn: null,

  // ---- rooms ---------------------------------------------------------------------------------
  maxPlayers: 8, // hard cap of a room
  defaultMaxPlayers: 8,
  lobbyRoom: 'lobby', // shared channel where public rooms announce themselves
  announceEveryMs: 4000, // public room -> lobby
  roomExpiryMs: 15000, // a listed room disappears this long after its last announcement
  maxListedRooms: 64,

  // ---- timeouts ------------------------------------------------------------------------------
  relayTimeoutMs: 8000, // no relay socket open after this long -> try the next strategy
  joinTimeoutMs: 20000, // nobody answered in the room after this long -> "room not found"

  // ---- state sync ----------------------------------------------------------------------------
  sendHz: 15, // own car state, unreliable channel
  interpDelayMs: 120, // remote cars are rendered this far in the past
  maxExtrapolateMs: 250, // how long a car may coast on its last velocity when packets stop
  staleMs: 4000, // no state for this long -> the car is hidden until packets resume
  snapDistance: 12, // metres: larger corrections teleport instead of blending
  pingEveryMs: 2000,
  tickEveryMs: 1000, // host/epoch gossip
  clockSyncFastMs: 400, // first few clock samples
  clockSyncSlowMs: 8000,

  // ---- limits for hostile input ----------------------------------------------------------------
  maxReliableBytes: 16384, // one reliable message
  maxUnreliableBytes: 1100, // one unreliable JSON message (state packets are fixed size)
  maxStatePerSecond: 40, // per peer; excess is dropped
  maxReliablePerSecond: 60, // per peer; excess is dropped
  maxChatPerSecond: 3, // per peer
  maxBumpPerSecond: 6, // per peer
  maxBumpImpulse: 90000, // N·s (≈ 1.5 t car at 60 m/s)
  nameMax: 16,
  roomNameMax: 24,
  chatMax: 120,
};

/** TURN servers from the config plus the optional ?turn=url,user,pass parameter. */
export function turnServers(params) {
  const list = Array.isArray(NET.turn) ? NET.turn.slice() : [];
  const raw = params?.get?.('turn');
  if (raw) {
    const [urls, username, credential] = raw.split(',');
    if (/^turns?:[\w.\-:[\]]+(\?transport=(udp|tcp))?$/i.test(urls || '')) {
      list.push(username ? { urls, username, credential: credential || '' } : { urls });
    } else {
      console.warn('[net] ignoring malformed ?turn= parameter');
    }
  }
  return list;
}
