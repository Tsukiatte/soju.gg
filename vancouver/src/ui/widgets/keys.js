// Human-readable names for key codes, input actions and gamepad buttons (options > Controls, HUD hints).
//   keyLabel('KeyW') -> 'W'      ACTION_LABELS[action] -> 'Accelerate'
//   PAD_FALLBACK: standard-mapping buttons per action, used until src/core/input.js exports PAD_BINDINGS
//   padLabel(index) -> 'A' | 'RT' ...

const NAMED = {
  ArrowUp: 'UP', ArrowDown: 'DOWN', ArrowLeft: 'LEFT', ArrowRight: 'RIGHT', Space: 'SPACE', Escape: 'ESC',
  Enter: 'ENTER', Backspace: 'BKSP', Tab: 'TAB', ShiftLeft: 'L-SHIFT', ShiftRight: 'R-SHIFT',
  ControlLeft: 'L-CTRL', ControlRight: 'R-CTRL', AltLeft: 'L-ALT', AltRight: 'R-ALT',
  Period: '.', Comma: ',', Slash: '/', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']',
  Minus: '-', Equal: '=', Backquote: '`', Backslash: '\\',
};

export function keyLabel(code) {
  if (NAMED[code]) return NAMED[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return 'NUM ' + code.slice(6).toUpperCase();
  return code.toUpperCase();
}

// Listed in this order in the controls screen. Actions missing here are shown with their raw name.
export const ACTION_LABELS = {
  throttle: 'Accelerate', brake: 'Brake / reverse', steerLeft: 'Steer left', steerRight: 'Steer right',
  handbrake: 'Handbrake / drift', nitro: 'Nitro', useItem: 'Use item', item: 'Use item', horn: 'Horn',
  lookBack: 'Look back', camera: 'Change camera', reset: 'Reset car', rewind: 'Rewind', lights: 'Headlights',
  shiftUp: 'Shift up (manual gears)', shiftDown: 'Shift down (manual gears)', gearbox: 'Automatic / manual gears', trafficLevel: 'Traffic level (light / realistic / heavy / swimmable)',radioNext: 'Next radio station', radioPrev: 'Previous radio station',
  map: 'Map', garage: 'Garage', photo: 'Photo mode', timeOfDay: 'Cycle time of day', chat: 'Chat',
  toggleHud: 'Hide / show HUD', freeCam: 'Free camera', pause: 'Pause', help: 'Controls and help',
  interact: 'Interact (jobs, tours)',
};
// Menu-only actions are not worth a row each.
export const HIDDEN_ACTIONS = new Set(['uiAccept', 'uiBack', 'uiUp', 'uiDown', 'uiLeft', 'uiRight']);

const PAD_NAMES = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'BACK', 'START', 'L3', 'R3', 'D-UP', 'D-DOWN', 'D-LEFT', 'D-RIGHT', 'GUIDE'];
export const padLabel = (i) => PAD_NAMES[i] || 'B' + i;

// Mirrors PAD_BUTTONS of src/core/input.js (not exported there); analog axes are added by hand.
export const PAD_FALLBACK = {
  handbrake: [0], lookBack: [1], nitro: [2], camera: [3], useItem: [5], horn: [10], reset: [8], pause: [9],
  garage: [13], radioNext: [15], radioPrev: [14], shiftUp: [5], shiftDown: [4],
};
export const PAD_ANALOG = { throttle: 'RT', brake: 'LT', steerLeft: 'L-STICK', steerRight: 'L-STICK', map: 'D-UP' };
