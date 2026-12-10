// "Register your plate": a local driver profile. The plate text is the player's name ('playerName' setting,
// game.profile.name) in multiplayer, chat and on the number plate. Saved on this device only.
import { h } from '../widgets/dom.js';

const FLAG_KEY = 'raincity.plateRegistered';
const BLOCK = ['FUCK', 'SHIT', 'CUNT', 'NIGG', 'FAG', 'KIKE', 'SPIC', 'CHINK', 'RETARD', 'NAZI', 'HITLER', 'RAPE', 'WHORE', 'SLUT', 'COCK', 'DICK', 'PUSSY'];

export function cleanPlate(raw) {
  return String(raw ?? '').toUpperCase().replace(/[^A-Z0-9 -]/g, '').replace(/ {2,}/g, ' ').slice(0, 8);
}
export function plateProblem(p) {
  const t = p.trim();
  if (t.length < 2) return 'At least 2 characters.';
  const flat = t.replace(/[ -]/g, '').replace(/0/g, 'O').replace(/1/g, 'I').replace(/3/g, 'E').replace(/5/g, 'S');
  if (BLOCK.some((w) => flat.includes(w.replace(/0/g, 'O')))) return 'Pick a different plate.';
  return '';
}
export function isRegistered(game) {
  try { if (localStorage.getItem(FLAG_KEY) === '1') return true; } catch { /* storage blocked */ }
  return game.settings?.get?.('plateRegistered') === true;
}
function randomPlate() {
  const L = 'ABCDEFGHJKLMNPRSTUVWXYZ';
  const r = (s) => s[Math.floor(Math.random() * s.length)];
  const d = () => String(Math.floor(Math.random() * 10));
  return r(L) + r(L) + r(L) + ' ' + d() + d() + d();
}

export default function registerScreen(game, ui) {
  let input = null;
  let preview = null;
  let msg = null;
  let next = 'main';

  function sync() {
    const v = cleanPlate(input.value);
    if (v !== input.value) input.value = v;
    preview.textContent = v.trim() || 'YOUR NAME';
    msg.textContent = v.trim().length >= 2 ? plateProblem(v) : '';
  }
  function submit() {
    const v = cleanPlate(input.value).trim();
    const bad = plateProblem(v);
    if (bad) { msg.textContent = bad; ui.sound?.('back'); input.focus(); return true; }
    game.settings?.set?.('playerName', v);
    if (game.profile) game.profile.name = v;
    game.settings?.set?.('plateRegistered', true);
    try { localStorage.setItem(FLAG_KEY, '1'); } catch { /* storage blocked */ }
    game.events?.emit?.('plateRegistered', { name: v });
    ui.sound?.('select');
    input.blur();
    ui.replace(next);
    return true;
  }

  return {
    closable: true,
    hidesHud: true,
    create(root) {
      root.classList.add('scr-register');
      input = h('input', { class: 'reg-input', type: 'text', maxlength: '8', spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Plate name' });
      preview = h('div', { class: 'reg-plate-text' });
      msg = h('div', { class: 'reg-msg' });
      input.addEventListener('input', sync);
      input.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') { e.preventDefault(); submit(); }
        else if (e.key === 'Escape') { e.preventDefault(); input.blur(); ui.replace(next); }
      });
      const random = h('button', { class: 'ui-btn reg-btn', type: 'button', text: 'Random' });
      random.addEventListener('click', () => { input.value = randomPlate(); sync(); input.focus(); });
      const ok = h('button', { class: 'ui-btn reg-btn reg-ok', type: 'button', text: 'Register' });
      ok.addEventListener('click', submit);
      root.append(h('div', { class: 'reg-card' },
        h('h2', { class: 'reg-title', text: 'Register your plate' }),
        h('div', { class: 'reg-plate' },
          h('div', { class: 'reg-plate-top', text: 'BRITISH COLUMBIA' }), preview,
          h('div', { class: 'reg-plate-bottom', text: 'BEAUTIFUL BRITISH COLUMBIA' })),
        input, msg,
        h('div', { class: 'reg-row' }, random, ok),
        h('div', { class: 'reg-hint', text: 'Type 2 to 8 letters, numbers, spaces or dashes. Enter = Register, Esc = skip.' }),
        h('div', { class: 'reg-small', text: 'Saved on this device. This is your name in multiplayer and on your plate.' })));
    },
    onShow(params) {
      next = (params && params.next) || 'main';
      const cur = game.settings?.get?.('playerName') || game.profile?.name || '';
      input.value = isRegistered(game) ? cleanPlate(cur) : '';
      sync();
      setTimeout(() => input.focus(), 0);
    },
    onAccept: submit,
    onBack() { ui.replace(next); return true; },
  };
}
