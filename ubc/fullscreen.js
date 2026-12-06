// Mobile full screen for both pages. On a touch device the first tap goes full screen and tries to lock landscape;
// a small button brings it back after the player leaves full screen. iPhone Safari has no full-screen API for pages,
// so there the button explains Add to Home Screen, which opens the game full screen (see manifest.webmanifest).
(() => {
  const touchy = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
  if (!touchy) return;
  const de = document.documentElement;
  const req = de.requestFullscreen || de.webkitRequestFullscreen;
  const isFull = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  const standalone = matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches || navigator.standalone;
  if (standalone) return;
  const go = () => {
    if (isFull() || !req) return;
    try {
      const p = req.call(de, { navigationUI: 'hide' });
      if (p && p.then) p.then(() => { try { screen.orientation.lock('landscape').catch(() => {}); } catch { /* unsupported */ } }).catch(() => {});
    } catch { /* blocked */ }
  };
  const btn = document.createElement('button');
  btn.id = 'fsBtn'; btn.type = 'button'; btn.setAttribute('aria-label', 'Full screen'); btn.textContent = '⛶';
  btn.style.cssText = 'position:fixed;z-index:9999;top:42%;left:calc(8px + env(safe-area-inset-left));width:38px;height:38px;border-radius:10px;border:1px solid rgba(255,255,255,.35);background:rgba(12,16,24,.55);color:#fff;font-size:20px;line-height:1;display:none;touch-action:manipulation';
  const tip = document.createElement('div');
  tip.style.cssText = 'position:fixed;z-index:9999;top:calc(42% + 46px);left:8px;max-width:260px;padding:10px 12px;border-radius:10px;background:rgba(12,16,24,.9);color:#fff;font:13px/1.35 system-ui,sans-serif;display:none';
  tip.textContent = 'For full screen on iPhone: tap Share, then “Add to Home Screen”, and open the game from there.';
  const sync = () => { btn.style.display = isFull() ? 'none' : 'block'; };
  btn.addEventListener('click', (e) => { e.stopPropagation(); if (req) go(); else { tip.style.display = tip.style.display === 'none' ? 'block' : 'none'; setTimeout(() => { tip.style.display = 'none'; }, 6000); } });
  addEventListener('DOMContentLoaded', () => { document.body.append(btn, tip); sync(); });
  document.addEventListener('fullscreenchange', sync); document.addEventListener('webkitfullscreenchange', sync);
  // the first real tap anywhere goes full screen (browsers only allow it inside a user gesture)
  const first = () => { go(); removeEventListener('touchend', first, true); removeEventListener('click', first, true); };
  if (req) { addEventListener('touchend', first, true); addEventListener('click', first, true); }
})();
