// Keyboard + gamepad -> named actions.
//
//   input.value('steer')      analog value (-1..1 or 0..1)
//   input.held('nitro')       boolean
//   input.pressed('camera')   true only on the frame the action went down
//   input.block('menu') / input.unblock('menu')   suppress gameplay actions while UI is open
//
// Gameplay actions are suppressed while blocked; UI actions (pause, map, garage, ui*) always work.

const KEYS = {
  throttle: ['KeyW', 'ArrowUp'],
  brake: ['KeyS', 'ArrowDown'],
  steerLeft: ['KeyA', 'ArrowLeft'],
  steerRight: ['KeyD', 'ArrowRight'],
  handbrake: ['Space'],
  nitro: ['ShiftLeft', 'ShiftRight'],
  horn: ['KeyH'],
  lookBack: ['KeyB'],
  // no Ctrl / Alt / Meta bindings anywhere: Ctrl+W closes the tab while accelerating
  useItem: ['KeyE', 'KeyF'],
  camera: ['KeyC'],
  reset: ['KeyR'],
  rewind: ['Backspace'],
  lights: ['KeyL'],
  radioNext: ['Period'],
  radioPrev: ['Comma'],
  photo: ['KeyP'],
  shiftUp: ['KeyX'],
  shiftDown: ['KeyZ'],
  gearbox: ['KeyN'], // automatic <-> manual gears
  trafficLevel: ['KeyK'], // cycle light / realistic / heavy / swimmable
  map: ['KeyM'],
  garage: ['KeyG', 'Tab'],
  pause: ['Escape'],
  timeOfDay: ['KeyT'],
  help: ['F1'],
  toggleHud: ['F2'],
  freeCam: ['KeyV'],
  chat: ['KeyY'],
  interact: ['KeyQ'],
  uiAccept: ['Enter'],
  uiBack: ['Escape'],
  uiUp: ['ArrowUp'],
  uiDown: ['ArrowDown'],
  uiLeft: ['ArrowLeft'],
  uiRight: ['ArrowRight'],
};

// Standard-mapping gamepad buttons
const PAD_BUTTONS = {
  handbrake: [0], // A
  lookBack: [1], // B
  nitro: [2], // X
  camera: [3], // Y
  useItem: [5], // RB
  horn: [10], // L3
  interact: [11], // R3: activities (courier jobs, tours)
  reset: [8], // Back/View (hold)
  pause: [9], // Start
  map: [16], // Guide (rarely exposed) — map is also on d-pad up
  garage: [13], // d-pad down
  radioNext: [15], // d-pad right
  radioPrev: [14], // d-pad left
  shiftUp: [5],
  shiftDown: [4],
  uiAccept: [0],
  uiBack: [1],
  uiUp: [12],
  uiDown: [13],
  uiLeft: [14],
  uiRight: [15],
};
const PAD_MAP_BUTTON = 12; // d-pad up opens the map while driving

const UI_ACTIONS = new Set([
  'pause', 'map', 'garage', 'toggleHud', 'help', 'photo', 'chat',
  'uiAccept', 'uiBack', 'uiUp', 'uiDown', 'uiLeft', 'uiRight',
]);

const PREVENT = new Set([
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab', 'Backspace', 'F1',
]);

export class Input {
  constructor(target = window) {
    this.keys = new Set();
    // Codes that went down since the last update(): a key tapped and released inside one frame
    // (keydown + keyup between two update() calls) still reads as down for exactly one frame.
    this._tapped = new Set();
    this._live = new Set(); // keys held now, or tapped since the last update (rebuilt per update)
    this._now = {};
    this._prev = {};
    this._blocks = new Set();
    this.pad = null; // last active gamepad snapshot
    this.usingPad = false;
    this.deadzone = 0.12;
    this.listenersEnabled = true;

    this._onKeyDown = (e) => {
      if (isTyping(e)) return;
      if (PREVENT.has(e.code)) e.preventDefault();
      this.keys.add(e.code);
      if (!e.repeat) this._tapped.add(e.code);
      this.usingPad = false;
    };
    this._onKeyUp = (e) => {
      this.keys.delete(e.code);
    };
    this._onBlur = () => {
      this.keys.clear();
      this._tapped.clear();
    };
    target.addEventListener('keydown', this._onKeyDown);
    target.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
    document.addEventListener('visibilitychange', this._onBlur);
  }

  block(reason) {
    this._blocks.add(reason);
  }
  unblock(reason) {
    this._blocks.delete(reason);
  }
  get blocked() {
    return this._blocks.size > 0;
  }

  _key(action) {
    const codes = KEYS[action];
    if (!codes) return false;
    for (let i = 0; i < codes.length; i++) if (this._live.has(codes[i])) return true;
    return false;
  }
  _padButton(action) {
    const p = this.pad;
    if (!p) return 0;
    const idx = PAD_BUTTONS[action];
    if (!idx) return 0;
    let v = 0;
    for (let i = 0; i < idx.length; i++) {
      const b = p.buttons[idx[i]];
      if (b) v = Math.max(v, b.value || (b.pressed ? 1 : 0));
    }
    return v;
  }

  /** Call once per frame before systems update. */
  update() {
    // gamepad snapshot
    this.pad = null;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) {
      if (p && p.connected && p.mapping === 'standard') {
        this.pad = p;
        break;
      }
    }
    if (!this.pad) for (const p of pads) if (p && p.connected) { this.pad = p; break; }

    const prev = this._prev;
    const now = this._now;
    for (const k in now) prev[k] = now[k];

    // latch taps: held keys plus anything pressed since the last update
    const live = this._live;
    live.clear();
    for (const c of this.keys) live.add(c);
    for (const c of this._tapped) live.add(c);
    this._tapped.clear();

    const p = this.pad;
    const dz = this.deadzone;
    const ax = (i) => {
      if (!p || p.axes.length <= i) return 0;
      const v = p.axes[i];
      const a = Math.abs(v);
      return a < dz ? 0 : (Math.sign(v) * (a - dz)) / (1 - dz);
    };
    const btn = (i) => (p && p.buttons[i] ? p.buttons[i].value || (p.buttons[i].pressed ? 1 : 0) : 0);

    const padSteer = ax(0);
    const padThrottle = btn(7);
    const padBrake = btn(6);
    if (p && (Math.abs(padSteer) > 0.2 || padThrottle > 0.2 || padBrake > 0.2)) this.usingPad = true;

    const kSteer = (this._key('steerRight') ? 1 : 0) - (this._key('steerLeft') ? 1 : 0);
    now.steer = Math.abs(padSteer) > Math.abs(kSteer) ? padSteer : kSteer;
    now.throttle = Math.max(this._key('throttle') ? 1 : 0, padThrottle);
    now.brake = Math.max(this._key('brake') ? 1 : 0, padBrake);
    now.lookX = ax(2);
    now.lookY = ax(3);

    for (const action in KEYS) {
      if (action === 'throttle' || action === 'brake' || action === 'steerLeft' || action === 'steerRight') continue;
      now[action] = Math.max(this._key(action) ? 1 : 0, this._padButton(action));
    }
    if (btn(PAD_MAP_BUTTON) > 0.5 && !this.blocked) now.map = 1;

    if (this.blocked) {
      for (const k in now) if (!UI_ACTIONS.has(k)) now[k] = 0;
    }
  }

  value(action) {
    return this._now[action] || 0;
  }
  held(action) {
    return (this._now[action] || 0) > 0.5;
  }
  pressed(action) {
    return (this._now[action] || 0) > 0.5 && !((this._prev[action] || 0) > 0.5);
  }
  released(action) {
    return !((this._now[action] || 0) > 0.5) && (this._prev[action] || 0) > 0.5;
  }
  /** Gamepad rumble (no-op when unsupported). */
  rumble(strong = 0.5, weak = 0.5, ms = 120) {
    const act = this.pad && this.pad.vibrationActuator;
    if (act && act.playEffect) {
      act.playEffect('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak }).catch(() => {});
    }
  }
  dispose() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('blur', this._onBlur);
    document.removeEventListener('visibilitychange', this._onBlur);
  }
}

function isTyping(e) {
  const t = e.target;
  if (!t || !t.tagName) return false;
  return t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable;
}

export const KEY_BINDINGS = KEYS;
export const PAD_BINDINGS = PAD_BUTTONS; // standard-mapping button indices per action (options: controls tab)
