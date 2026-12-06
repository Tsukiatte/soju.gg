// Where the multiplayer servers live. Leave both empty when the site is run with `node tools/serve.mjs`
// (rooms are then on the same computer). On a static host such as GitHub Pages, put the public
// wss:// addresses of a machine running that same command here, e.g.
//   wander: 'wss://play.example.com/ws', kart: 'wss://play.example.com/kartws'
window.UBC_SERVERS = location.protocol === 'https:' || /soju\.gg$/.test(location.hostname)
  ? { wander: 'wss://ubc-wander.ubc-wander-worker.workers.dev/ws', kart: 'wss://ubc-wander.ubc-wander-worker.workers.dev/kartws' }
  : { wander: '', kart: '' }; // local copies keep using node tools/serve.mjs
// Kart only for now: the start screen (index.html) goes straight to kart.html and kart hides its links back to Wander.
// Set to false to bring back Wander (explore) and the mode picker.
window.UBC_KART_ONLY = true;
if (window.UBC_SERVERS.kart) window.UBC_KART_WS = window.UBC_SERVERS.kart;
