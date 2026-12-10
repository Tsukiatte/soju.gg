// HUD widgets of the activities system (owner: activities): result cards, the courier job panel and the
// "press Q" prompt. Lives inside the HUD element (hidden with it: F1, menus, map) or the body without a UI.
// Styling uses the UI kit tokens of src/ui/ui.css (--u, --accent, --navy, --f-display ...); the rules are
// injected once as <style id="activities-css"> because ui.css belongs to ui-core.
//
//   const cards = createCards(game)
//   cards.show({kicker, big, unit?, sub?, stars?: [n, of], money?, note?, kind: 'trap'|'good'|'bad'|'umbrella'}, ms?)
//   cards.prompt(text | null, keyText)          // bottom-centre interact prompt; null hides it
//   cards.job({dest, timeS, cargo, hit?} | null) // courier panel (top right, under the money)
//   cards.dispose()
import { fmtMoney } from '../ui/widgets/dom.js';

const CARD_MS = 4200;

const CSS = `
.act-layer { position: absolute; inset: 0; pointer-events: none; }
.act-card { position: absolute; right: var(--edge, calc(var(--u) * 28)); top: calc(var(--u) * 250); width: calc(var(--u) * 300);
  opacity: 0; transform-origin: 100% 0; }
.act-card.is-show { animation: act-card var(--act-ms, 4.2s) linear both; }
@keyframes act-card { 0% { opacity: 0; transform: translateX(calc(var(--u) * 40)) skewX(-6deg); } 3% { opacity: 1; transform: none; }
  90% { opacity: 1; transform: none; } 100% { opacity: 0; transform: translateX(calc(var(--u) * 30)); } }
.act-card-box { position: relative; padding: calc(var(--u) * 10) calc(var(--u) * 18) calc(var(--u) * 12); background: var(--grad-panel);
  border-left: calc(var(--u) * 6) solid var(--accent); box-shadow: calc(var(--u) * 5) calc(var(--u) * 5) 0 rgba(3, 6, 16, .7);
  transform: skewX(var(--skew)); }
.act-card-box > * { transform: skewX(calc(var(--skew) * -1)); }
.act-card .hud-label { display: block; }
.act-card-big { display: block; margin: calc(var(--u) * 4) 0 0; font: italic 900 calc(var(--u) * 50)/1 var(--f-display);
  color: var(--ink); text-shadow: var(--hard); letter-spacing: .02em; white-space: nowrap; }
.act-card-big small { font-size: .46em; letter-spacing: .1em; color: var(--ink-dim); margin-left: .25em; }
.act-card-sub { display: block; margin-top: calc(var(--u) * 4); font: 600 calc(var(--u) * 16)/1.15 var(--f-text); color: var(--ink-dim);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.act-card-row { display: flex; align-items: center; gap: calc(var(--u) * 12); margin-top: calc(var(--u) * 8); }
.act-stars { display: flex; gap: calc(var(--u) * 4); }
.act-stars i { width: calc(var(--u) * 20); height: calc(var(--u) * 20); background: rgba(163, 174, 219, .25);
  clip-path: polygon(50% 0, 61% 35%, 98% 35%, 68% 57%, 79% 91%, 50% 70%, 21% 91%, 32% 57%, 2% 35%, 39% 35%); }
.act-stars i.on { background: var(--accent); }
.act-card-money { font: italic 900 calc(var(--u) * 26)/1 var(--f-display); color: var(--good); text-shadow: var(--hard); }
.act-card-note { margin-left: auto; font: italic 700 calc(var(--u) * 15)/1 var(--f-display); letter-spacing: .14em; color: var(--ink-dim); }
.act-card-note.is-best { color: var(--accent); }
.act-card-bad .act-card-box { border-left-color: var(--bad); } .act-card-bad .hud-label { color: var(--bad); }
.act-card-good .act-card-box { border-left-color: var(--good); }
.act-card-big.is-long { font-size: calc(var(--u) * 30); line-height: 1.02; white-space: normal; }
.act-card-tour { width: calc(var(--u) * 340); }
.act-card-tour .act-card-box, .act-card-good.is-wrap .act-card-box { border-left-color: #3fbf4f; }
.act-card-tour .hud-label { color: #7be38a; }
.act-card.is-wrap .act-card-sub { white-space: normal; display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; line-height: 1.2; }
.act-card-umbrella .act-card-box { border-left-color: #e8403a; } .act-card-umbrella .hud-label { color: #ff8a7a; }
.act-prompt { position: absolute; left: 0; right: 0; margin: 0 auto; width: max-content; bottom: calc(var(--u) * 150); display: none;
  align-items: center; gap: calc(var(--u) * 10); padding: calc(var(--u) * 7) calc(var(--u) * 18) calc(var(--u) * 7) calc(var(--u) * 10);
  background: rgba(11, 16, 32, .86); border-bottom: calc(var(--u) * 3) solid var(--accent);
  font: italic 700 calc(var(--u) * 20)/1 var(--f-display); letter-spacing: .1em; color: var(--ink); text-transform: uppercase; }
.act-prompt.is-on { display: flex; animation: ui-pop .12s ease-out both; }
.act-job { position: absolute; right: var(--edge, calc(var(--u) * 28)); top: calc(var(--u) * 112); width: calc(var(--u) * 260); display: none;
  padding: calc(var(--u) * 8) calc(var(--u) * 14) calc(var(--u) * 10); background: rgba(11, 16, 32, .82);
  border-right: calc(var(--u) * 5) solid var(--cool); text-align: right; }
.act-job.is-on { display: block; }
.act-job.is-hit { animation: act-hit .35s ease-out; }
@keyframes act-hit { 0% { transform: translateX(calc(var(--u) * -8)); border-right-color: var(--bad); } 40% { transform: translateX(calc(var(--u) * 6)); }
  100% { transform: none; } }
.act-job .hud-label { color: var(--cool); }
.act-job-dest { display: block; margin-top: calc(var(--u) * 4); font: italic 800 calc(var(--u) * 20)/1.05 var(--f-display); color: var(--ink);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.act-job-time { display: block; margin-top: calc(var(--u) * 4); font: 800 calc(var(--u) * 28)/1 var(--f-digital); color: var(--ink); }
.act-job-time.is-low { color: var(--bad); }
.act-job-cargo { display: flex; align-items: center; gap: calc(var(--u) * 8); margin-top: calc(var(--u) * 6);
  font: italic 700 calc(var(--u) * 13)/1 var(--f-display); letter-spacing: .14em; color: var(--ink-dim); }
.act-job-bar { position: relative; flex: 1; height: calc(var(--u) * 8); background: rgba(163, 174, 219, .2); }
.act-job-bar i { position: absolute; inset: 0; transform-origin: 0 50%; background: linear-gradient(90deg, var(--bad), var(--accent) 50%, var(--good)); }
`;

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

export function createCards(game) {
  if (!document.getElementById('activities-css')) {
    const st = el('style');
    st.id = 'activities-css';
    st.textContent = CSS;
    document.head.appendChild(st);
  }
  const layer = el('div', 'act-layer');
  let parent = null;
  const attach = () => {
    const p = game.systems.ui?.hud?.el || document.body;
    if (p !== parent) {
      parent = p;
      p.appendChild(layer);
    }
  };
  attach();

  // result card
  const card = el('div', 'act-card');
  const box = card.appendChild(el('div', 'act-card-box'));
  const kicker = box.appendChild(el('span', 'hud-label'));
  const big = box.appendChild(el('span', 'act-card-big'));
  const sub = box.appendChild(el('span', 'act-card-sub'));
  const row = box.appendChild(el('div', 'act-card-row'));
  const stars = row.appendChild(el('div', 'act-stars'));
  const money = row.appendChild(el('span', 'act-card-money'));
  const note = row.appendChild(el('span', 'act-card-note'));
  layer.appendChild(card);

  // interact prompt
  const prompt = el('div', 'act-prompt');
  const promptKey = prompt.appendChild(el('span', 'ui-key'));
  const promptText = prompt.appendChild(el('span'));
  layer.appendChild(prompt);

  // courier panel
  const job = el('div', 'act-job');
  job.appendChild(el('span', 'hud-label', 'COURIER'));
  const jobDest = job.appendChild(el('span', 'act-job-dest'));
  const jobTime = job.appendChild(el('span', 'act-job-time'));
  const cargoRow = job.appendChild(el('div', 'act-job-cargo'));
  cargoRow.appendChild(el('span', null, 'CARGO'));
  const bar = cargoRow.appendChild(el('div', 'act-job-bar')).appendChild(el('i'));
  const cargoPct = cargoRow.appendChild(el('span'));
  layer.appendChild(job);

  let lastTimeText = '';
  let lastPrompt = '';

  return {
    show(c, ms = CARD_MS) {
      attach();
      card.className = 'act-card act-card-' + (c.kind || 'trap');  // is-wrap is toggled below
      kicker.textContent = c.kicker || '';
      big.textContent = c.big ?? '';
      big.classList.toggle('is-long', String(c.big ?? '').length > 9);
      card.classList.toggle('is-wrap', String(c.sub || '').length > 34);
      if (c.unit) big.appendChild(el('small', null, c.unit));
      sub.textContent = c.sub || '';
      sub.style.display = c.sub ? '' : 'none';
      stars.replaceChildren();
      if (c.stars) for (let i = 0; i < c.stars[1]; i++) stars.appendChild(el('i', i < c.stars[0] ? 'on' : ''));
      money.textContent = c.money ? '+' + fmtMoney(c.money) : '';
      note.textContent = c.note || '';
      note.className = 'act-card-note' + (c.best ? ' is-best' : '');
      row.style.display = c.stars || c.money || c.note ? '' : 'none';
      card.style.setProperty('--act-ms', ms / 1000 + 's');
      card.classList.remove('is-show');
      void card.offsetWidth;
      card.classList.add('is-show');
    },
    prompt(text, keyText) {
      const k = text ? text + '|' + keyText : '';
      if (k === lastPrompt) return;
      lastPrompt = k;
      attach();
      prompt.classList.toggle('is-on', !!text);
      if (text) {
        promptKey.textContent = keyText;
        promptText.textContent = text;
      }
    },
    job(j) {
      attach();
      job.classList.toggle('is-on', !!j);
      if (!j) return;
      jobDest.textContent = j.dest;
      const s = Math.max(0, Math.ceil(j.timeS));
      const t = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
      if (t !== lastTimeText) {
        lastTimeText = t;
        jobTime.textContent = t;
        jobTime.classList.toggle('is-low', s <= 20);
      }
      const f = Math.max(0, Math.min(1, j.cargo / 100));
      bar.style.transform = `scaleX(${f})`;
      cargoPct.textContent = Math.round(j.cargo) + '%';
      if (j.hit) {
        job.classList.remove('is-hit');
        void job.offsetWidth;
        job.classList.add('is-hit');
      }
    },
    dispose() {
      layer.remove();
    },
  };
}
