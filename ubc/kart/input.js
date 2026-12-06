// Keyboard, touch and gamepad folded into one control state. Steering is +1 = left, -1 = right.
const keys = new Set(), edge = { item: false, horn: false, reset: false, pause: false };
const touch = { on: false, steer: 0, brake: false, drift: false, gas: false, id: null, x0: 0 };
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
  // touch: drag anywhere on the left pad to steer; buttons on the right
  const pad = root.querySelector('#tSteer'), knob = root.querySelector('#tKnob');
  const setKnob = () => { knob.style.transform = `translateX(${-touch.steer * 46}px)`; };
  pad.addEventListener('pointerdown', (e) => { touch.id = e.pointerId; touch.x0 = e.clientX; touch.steer = 0; try { pad.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ } pad.classList.add('on'); state.isTouch = true; e.preventDefault(); });
  pad.addEventListener('pointermove', (e) => { if (e.pointerId !== touch.id) return; touch.steer = Math.max(-1, Math.min(1, (touch.x0 - e.clientX) / 52)); setKnob(); });
  const up = (e) => { if (e.pointerId !== touch.id) return; touch.id = null; touch.steer = 0; setKnob(); pad.classList.remove('on'); };
  pad.addEventListener('pointerup', up); pad.addEventListener('pointercancel', up);
  const hold = (sel, key) => { const b = root.querySelector(sel); b.addEventListener('pointerdown', (e) => { touch[key] = true; b.classList.add('on'); try { b.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ } state.isTouch = true; e.preventDefault(); }); const off = () => { touch[key] = false; b.classList.remove('on'); }; b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); };
  hold('#tDrift', 'drift'); hold('#tBrake', 'brake'); hold('#tGas', 'gas');
  const tap = (sel, key) => root.querySelector(sel).addEventListener('pointerdown', (e) => { edge[key] = true; state.isTouch = true; e.preventDefault(); });
  tap('#tItem', 'item'); tap('#tHorn', 'horn'); tap('#itemSlot', 'item');
  root.addEventListener('contextmenu', (e) => e.preventDefault());
}

export function read(dt) {
  const k = (...c) => c.some((x) => keys.has(x));
  const want = (k('KeyA', 'ArrowLeft') ? 1 : 0) - (k('KeyD', 'ArrowRight') ? 1 : 0);
  kSteer += Math.sign(want - kSteer) * Math.min(Math.abs(want - kSteer), dt * (want === 0 ? 9 : 6.5));
  let steer = kSteer, gas = k('KeyW', 'ArrowUp') ? 1 : 0, brake = k('KeyS', 'ArrowDown') ? 1 : 0, drift = k('Space', 'ShiftLeft', 'ShiftRight');
  if (touch.id != null) steer = touch.steer;
  if (state.isTouch) { if (touch.brake) brake = 1; if (touch.drift) drift = true; if (touch.gas || (state.autoGas && !touch.brake)) gas = 1; }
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
