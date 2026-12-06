// Thin WebSocket client for kart/server/server.mjs. The game works without it (solo vs bots);
// when the server is reachable it adds the matchmaking queue and shared leaderboards.
const q = new URLSearchParams(location.search);
// Where the game server is, in order: ?server=, window.UBC_KART_WS (set by a small config script before this module loads),
// on https the same host under this page's folder (wss://host/<base path>/kartws, for a reverse proxy), else ws://host:8787.
// CONFIGURED = somebody named a server. Without that, an https page (a static host) probes its own /kartws once and,
// if nothing answers, marks multiplayer as not set up (Net.off) and stops: no retry loop, no ws:// from an https page.
const CONFIGURED = !!(q.get('server') || (typeof window.UBC_KART_WS === 'string' && window.UBC_KART_WS)) || location.protocol !== 'https:';
const BASE = location.pathname.replace(/[^/]*$/, '');
export const SERVER_URL = q.get('server') || (typeof window.UBC_KART_WS === 'string' && window.UBC_KART_WS) || (location.protocol === 'https:' ? `wss://${location.host}${BASE}kartws` : `ws://${location.hostname || 'localhost'}:${q.get('port') || 8787}`);

export const Net = { state: 'offline', online: 0, queued: 0, racing: 0, ws: null, handlers: {}, host: false, hello: null, retry: null, quiet: false, off: false };
export const on = (type, fn) => { Net.handlers[type] = fn; };
const fire = (type, m) => { const f = Net.handlers[type]; if (f) f(m); };

export function connect() {
  if (Net.ws || Net.off || q.get('offline') != null) return; clearTimeout(Net.retry);
  let ws, opened = false; try { ws = new WebSocket(SERVER_URL); } catch { if (!CONFIGURED) { Net.off = true; fire('status'); } return; }
  Net.ws = ws; Net.state = 'connecting'; fire('status');
  ws.onopen = () => { opened = true; Net.everOn = true; Net.state = 'online'; if (Net.hello) send(Net.hello); fire('status'); };
  ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } if (m.t === 'online') { Net.online = m.n; Net.queued = m.queued; Net.racing = m.racing; fire('status'); return; } fire(m.t, m); };
  ws.onclose = () => { const was = Net.state; Net.ws = null; Net.state = 'offline'; Net.host = false; if (CONFIGURED || Net.everOn || opened) fire('status'); if (was === 'online') fire('drop'); if (!CONFIGURED && !Net.everOn) { Net.off = true; fire('status'); return; } Net.retry = setTimeout(connect, 6000); };
  ws.onerror = () => { /* onclose follows */ };
}
export function send(m) { if (Net.ws && Net.ws.readyState === 1) { Net.ws.send(JSON.stringify(m)); return true; } return false; }
export function setHello(h) { Net.hello = { t: 'hello', ...h }; send(Net.hello); }
