// Keyboard, touch and gamepad folded into one control state. Steering is +1 = left, -1 = right.
const keys = new Set(), edge = { item: false, horn: false, reset: false, pause: false };
const touch = { on: false, steer: 0, raw: 0, brake: false, stickBrake: false, drift: false, gas: false, id: null, ox: 0, oy: 0 };
const JOY_R = 58, JOY_DEAD = 0.1, JOY_CURVE = 1.35;   // px of travel for full lock, deadzone, response curve (fine near centre, full lock at the edge)
const buzz = (ms) => { try { navigator.vibrate && navigator.vibrate(ms); } catch { /* unsupported */ } };
let kSteer = 0, padPrev = {};
export const state = { steer: 0, gas: 0, brake: 0, drift: false, item: false, horn: false, reset: false, pause: false, autoGas: false, isTouch: false };
const MAP = { item: ['KeyE', 'KeyX', 'KeyF', 'Enter'], horn: ['KeyH'], reset: ['KeyR'], pause: ['Escape', 'KeyP'] };

export function initInput(root) {
  addEventListener('keydown', (e) => {
    if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    if (!e.repeat) for (const k in MAP) if (MAP[k].includes(e.code)) edge[k] = true;
    keys.add(e.code); if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());
  // touch: a floating analog stick. It appears under the thumb anywhere on the left half and is dragged along when the
  // thumb goes past its edge, so you never run out of travel; pull it down to brake.
  const pad = root.querySelector('#tSteer'), joy = root.querySelector('#tJoy'), knob = root.querySelector('#tKnob');
  const place = (x, y) => { const r = pad.getBoundingClientRect(); joy.style.left = (x - r.left) + 'px'; joy.style.top = (y - r.top - 70) + 'px'; joy.style.bottom = 'auto'; };
  const rest = () => { joy.style.left = ''; joy.style.top = ''; joy.style.bottom = ''; knob.style.transform = ''; };
  const move = (x, y) => {
    let dx = x - touch.ox, dy = y - touch.oy; const d = Math.hypot(dx, dy);
    if (d > JOY_R) { const k = (d - JOY_R) / d; touch.ox += dx * k; touch.oy += dy * k; dx -= dx * k; dy -= dy * k; place(touch.ox, touch.oy); }
    const sx = dx / JOY_R, m = Math.max(0, (Math.abs(sx) - JOY_DEAD) / (1 - JOY_DEAD));
    touch.raw = -Math.sign(sx) * Math.pow(m, JOY_CURVE);
    const brk = dy / JOY_R > 0.62 && Math.abs(sx) < 0.75; if (brk !== touch.stickBrake) { touch.stickBrake = brk; pad.classList.toggle('brk', brk); if (brk) buzz(8); }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
  };
  pad.addEventListener('pointerdown', (e) => { if (touch.id != null) return; touch.id = e.pointerId; touch.ox = e.clientX; touch.oy = e.clientY; touch.raw = 0; place(e.clientX, e.clientY); knob.style.transform = ''; try { pad.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ } pad.classList.add('on'); state.isTouch = true; e.preventDefault(); });
  pad.addEventListener('pointermove', (e) => { if (e.pointerId === touch.id) move(e.clientX, e.clientY); });
  const up = (e) => { if (e.pointerId !== touch.id) return; touch.id = null; touch.raw = 0; touch.stickBrake = false; pad.classList.remove('on', 'brk'); rest(); };
  pad.addEventListener('pointerup', up); pad.addEventListener('pointercancel', up);
  const hold = (sel, key) => { const b = root.querySelector(sel); b.addEventListener('pointerdown', (e) => { touch[key] = true; b.classList.add('on'); if (key === 'drift') buzz(12); try { b.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ } state.isTouch = true; e.preventDefault(); }); const off = () => { touch[key] = false; b.classList.remove('on'); }; b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); };
  hold('#tDrift', 'drift'); hold('#tBrake', 'brake'); hold('#tGas', 'gas');
  const tap = (sel, key) => { const b = root.querySelector(sel); b.addEventListener('pointerdown', (e) => { edge[key] = true; state.isTouch = true; b.classList.add('on'); if (key === 'item') buzz(15); e.preventDefault(); }); const off = () => b.classList.remove('on'); b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('pointerleave', off); };
  tap('#tItem', 'item'); tap('#tHorn', 'horn'); tap('#itemSlot', 'item');
  root.addEventListener('contextmenu', (e) => e.preventDefault());
}

export function read(dt) {
  const k = (...c) => c.some((x) => keys.has(x));
  const want = (k('KeyA', 'ArrowLeft') ? 1 : 0) - (k('KeyD', 'ArrowRight') ? 1 : 0);
  kSteer += Math.sign(want - kSteer) * Math.min(Math.abs(want - kSteer), dt * (want === 0 ? 9 : 6.5));
  let steer = kSteer, gas = k('KeyW', 'ArrowUp') ? 1 : 0, brake = k('KeyS', 'ArrowDown') ? 1 : 0, drift = k('Space', 'ShiftLeft', 'ShiftRight');
  touch.steer += (touch.raw - touch.steer) * Math.min(1, dt * 22);   // a touch of smoothing against thumb jitter
  if (touch.id != null || Math.abs(touch.steer) > 0.01) steer = touch.steer;
  if (state.isTouch) { if (touch.brake || touch.stickBrake) brake = 1; if (touch.drift) drift = true; if (touch.gas || (state.autoGas && !touch.brake)) gas = 1; }
  const gp = navigator.getGamepads ? [...navigator.getGamepads()].find((g) => g && g.connected) : null;
  if (gp) {
    const b = (i) => !!(gp.buttons[i] && (gp.buttons[i].pressed || gp.buttons[i].value > 0.4)), ax = Math.abs(gp.axes[0]) > 0.14 ? gp.axes[0] : 0;
    if (ax) steer = -Math.sign(ax) * Math.pow(Math.abs(ax), 1.4); if (b(14)) steer = 1; if (b(15)) steer = -1;
    if (b(7) || b(0)) gas = 1; if (b(6) || b(1)) brake = 1; if (b(5) || b(2)) drift = true;
    for (const [i, key] of [[3, 'item'], [4, 'item'], [10, 'horn'], [9, 'pause'], [8, 'reset']]) { const d = b(i); if (d && !padPrev[i]) edge[key] = true; padPrev[i] = d; }
  }
  state.steer = steer; state.gas = gas; state.brake = brake; state.drift = drift;
  for (const key in edge) { state[key] = edge[key]; edge[key] = false; }
  return state;
}
