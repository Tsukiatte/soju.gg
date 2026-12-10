// In-game HUD (visible in roam / race, hidden in menus, photo mode and with F2).
//   createHud(game, ui, parent) -> { el, visible, update(dt), setMode(mode), setHidden(reason, on),
//                                    toggleUser(), onKey(code) -> handled, dispose() }
// Driven by game.player.vehicle (speed, rpm, gear, nitro) and the events of ARCHITECTURE 6.2:
// scoreChanged / nearMiss / comboEnded, moneyChanged, discovery, areaChanged / streetChanged,
// raceState / raceCountdown / raceLap / racePosition / raceCheckpoint / raceFinish, itemGot / itemUsed,
// boost, netState / netPlayers / netChat / netPlayerJoined / netPlayerLeft.
// #hud-minimap is an empty container (bottom left) for the minimap owner.
// Rules: text changes at most ~15 times a second, moving parts use CSS transforms and pre-built
// strings only, nothing is allocated per frame.
import { h, fmtInt, fmtMoney, fmtTime } from './widgets/dom.js';
import { buildTach } from './widgets/gauge.js';
import { createCoach } from './coach.js';

const FAST_HZ = 15;
const SLOW_S = 0.25;
const COMBO_TIMEOUT_S = 5; // used when the score system does not expose its own timer
const POPUPS = 5;
const CHAT_LINES = 6;
const CHAT_MAX_LEN = 120;
const MAX_PLAYERS = 8;
const MONEY_ANIM_S = 0.7;
const SCORE_LINGER_S = 2.6;
const CHAT_CODES = ['KeyY', 'Enter', 'NumpadEnter'];
const ORDINAL = ['TH', 'ST', 'ND', 'RD'];
const KMH = 3.6;
const MPH = 2.236936;
const START_WORD_MS = 1900; // race start word under GO!
const START_WORD_ROCKET = '#ffd23a';

const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
const SCALE_T = [];
for (let i = 0; i <= 100; i++) SCALE_T.push('scaleX(' + (i / 100).toFixed(2) + ')');

const ordinal = (n) => (n % 100 >= 11 && n % 100 <= 13 ? 'TH' : ORDINAL[n % 10] || 'TH');
function restart(el, cls) {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

export function createHud(game, ui, parent) {
  const { events, settings } = game;
  const hidden = new Set(['mode']);
  const offs = [];
  const on = (name, fn) => offs.push(events.on(name, fn));

  // ---- elements --------------------------------------------------------------------------------
  const tach = buildTach();
  const gear = h('div', { class: 'hud-gear', text: 'N' });
  tach.el.appendChild(gear);
  const d = [h('b', { class: 'dim', text: '0' }), h('b', { class: 'dim', text: '0' }), h('b', { text: '0' })];
  const unit = h('span', { class: 'hud-unit', text: 'KM/H' });
  const nitroFill = h('i');
  const nitro = h('div', { class: 'hud-nitro is-off' }, h('span', { text: 'NITRO' }), h('div', { class: 'hud-bar' }, nitroFill));
  const gauges = h('div', { class: 'hud-gauges' },
    h('div', { class: 'hud-speedbox' }, h('div', { class: 'hud-speed' }, d, unit), nitro), tach.el);

  const street = h('div', { class: 'hud-street' }, h('span'));
  const chatFeed = h('div', { class: 'hud-chat-feed' });
  const chatLines = [];
  for (let i = 0; i < CHAT_LINES; i++) chatLines.push(chatFeed.appendChild(h('div', { class: 'hud-chat-line' }, h('b'), h('span'))));
  const chatInput = h('input', { class: 'hud-chat-input', type: 'text', maxlength: CHAT_MAX_LEN, placeholder: 'Say something…', spellcheck: 'false', autocomplete: 'off' });
  const chat = h('div', { class: 'hud-chat' }, chatFeed, chatInput);
  const minimap = h('div', { id: 'hud-minimap' });
  const bl = h('div', { class: 'hud-bl' }, chat, street, minimap);

  const scoreVal = h('b', { text: '0' });
  const scoreMult = h('em', { text: 'x1' });
  const comboFill = h('i');
  const scoreBest = h('span', { class: 'hud-score-best' });
  const score = h('div', { class: 'hud-score' },
    h('div', { class: 'hud-label', text: 'CUT-UP' }), h('div', { class: 'hud-score-row' }, scoreVal, scoreMult),
    h('div', { class: 'hud-bar hud-combo' }, comboFill), scoreBest);
  const posNum = h('b', { text: '1' });
  const posSuf = h('span', { text: 'ST' });
  const posOf = h('em', { text: '/1' });
  const pos = h('div', { class: 'hud-pos' }, posNum, h('div', { class: 'hud-pos-side' }, posSuf, posOf));
  const tl = h('div', { class: 'hud-tl' }, pos, score);

  const moneyVal = h('b', { text: '$0' });
  const moneyDelta = h('em');
  const money = h('div', { class: 'hud-money' }, moneyVal, moneyDelta);
  const lapVal = h('b', { text: '1/1' });
  const timerVal = h('b', { text: '0:00.00' });
  const splitVal = h('div', { class: 'hud-split' });
  const raceBox = h('div', { class: 'hud-race' },
    h('div', { class: 'hud-race-cell' }, h('span', { class: 'hud-label', text: 'LAP' }), lapVal),
    h('div', { class: 'hud-race-cell hud-timer' }, h('span', { class: 'hud-label', text: 'TIME' }), timerVal), splitVal);
  const roomTag = h('div', { class: 'hud-room' });
  const playerRows = [];
  const players = h('div', { class: 'hud-players' }, roomTag);
  for (let i = 0; i < MAX_PLAYERS; i++) playerRows.push(players.appendChild(h('div', { class: 'hud-player' }, h('i'), h('span'), h('em'))));
  const fps = h('div', { class: 'hud-fps' });
  const tr = h('div', { class: 'hud-tr' }, money, raceBox, players, fps);

  const area = h('div', { class: 'hud-area' }, h('b'), h('span'));
  const itemName = h('b', { text: '' });
  // the key that fires the item is printed on the item itself
  const itemKey = h('kbd', { class: 'ui-key', text: 'E' });
  const item = h('div', { class: 'hud-item' }, h('span', { class: 'hud-label', text: 'ITEM' }), itemName,
    h('span', { class: 'hud-item-use' }, h('span', { class: 'hud-label', text: 'PRESS' }), itemKey));
  // always-visible key strip (bottom centre): nobody should have to hunt for a key in a party game
  const keyStrip = h('div', { class: 'hud-keys' });
  let stripSig = '';
  function fillKeys() {
    const mode = el ? el.dataset.mode : '';
    const auto = settings.get('autoGearbox') !== false;
    const pad = !!game.input?.usingPad;
    const sig = mode + (auto ? 'a' : 'm') + (pad ? 'p' : 'k') + trafficLevelNow();
    if (sig === stripSig) return;
    stripSig = sig;
    const rows = pad
      ? [['RT', 'Gas'], ['LT', 'Brake'], ['A', 'Drift'], ['X', 'Nitro']]
      : [['W A S D', 'Drive'], ['SPACE', 'Drift'], ['SHIFT', 'Nitro']];
    if (mode === 'race') rows.push([pad ? 'RB' : 'E', 'Use item']);
    if (!pad) {
      rows.push(['R', 'Reset']);
      if (!auto) rows.push(['X', 'Gear up'], ['Z', 'Gear down']);
      rows.push(['N', auto ? 'Gears: auto' : 'Gears: manual']);
      if (mode === 'roam') rows.push(['K', 'Traffic: ' + trafficLevelNow()], ['M', 'Map'], ['G', 'Garage'], ['F1', 'Help']);
    }
    keyStrip.textContent = '';
    for (const [k, t] of rows) keyStrip.appendChild(h('span', null, h('kbd', { class: 'ui-key', text: k }), h('em', { text: t })));
    itemKey.textContent = pad ? 'RB' : 'E';
  }
  function cycleTraffic() {
    const levels = ['light', 'realistic', 'heavy', 'swimmable'];
    const t = game.systems?.traffic;
    const cur = trafficLevelNow();
    const next = levels[(levels.indexOf(cur) + 1) % levels.length];
    if (t) t._level = null; // a ?traffic= URL override yields to the key
    settings.set('trafficLevel', next);
    ui?.toast?.('Traffic: ' + next, { kind: 'good' });
    fillKeys();
  }
  function trafficLevelNow() {
    return game.systems?.traffic?.level ?? settings.get('trafficLevel') ?? 'swimmable';
  }
  function toggleGearbox() {
    const auto = settings.get('autoGearbox') !== false;
    settings.set('autoGearbox', !auto);
    ui?.toast?.(auto ? 'Manual gears: X shifts up, Z shifts down' : 'Automatic gears', { kind: 'good' });
    fillKeys();
  }
  const radio = h('div', { class: 'hud-radio' }, h('span', { class: 'hud-label', text: 'RADIO' }), h('b'), h('em'));
  const postcard = h('div', { class: 'hud-postcard' },
    h('div', { class: 'hud-postcard-frame' }, h('span', { class: 'hud-label', text: 'POSTCARD FOUND' }), h('b'), h('em')),
    h('div', { class: 'hud-postcard-reward' }));

  const popups = [];
  const popupBox = h('div', { class: 'hud-popups' });
  for (let i = 0; i < POPUPS; i++) popups.push(popupBox.appendChild(h('div', { class: 'hud-popup' }, h('b'), h('span'))));
  const count = h('div', { class: 'hud-count' });
  // race start word ('ROCKET START!' / 'GOOD START!' / 'WHEELSPIN!') right under GO!; styled inline (race part)
  const countSub = h('div', { class: 'hud-count-sub' });
  countSub.style.cssText = 'position:absolute;left:50%;top:calc(36% + var(--u) * 122);opacity:0;white-space:nowrap;' +
    'transform:translate(-50%,-50%);font:italic 900 calc(var(--u) * 58)/1 var(--f-display);letter-spacing:.08em;padding:0 .12em;' +
    'color:var(--ink);-webkit-text-stroke:calc(var(--u) * 3) var(--navy);paint-order:stroke fill;' +
    'text-shadow:calc(var(--u) * 5) calc(var(--u) * 5) 0 rgba(3,6,16,.8);pointer-events:none;';
  const banner = h('div', { class: 'hud-banner' }, h('b'), h('span'));
  const wrong = h('div', { class: 'hud-wrong', text: 'WRONG WAY' });
  // first-run coach (src/ui/coach.js): one short tip at a time in the top-centre column, over the sky
  const coach = createCoach(game, ui);
  const tc = h('div', { class: 'hud-tc' }, area, item, coach.el, radio);

  const el = h('div', { id: 'hud', class: 'hud is-hidden' }, tl, tc, tr, bl, gauges, popupBox, count, countSub, banner, wrong, postcard, keyStrip);
  parent.appendChild(el);

  // ---- state -----------------------------------------------------------------------------------
  let fastT = 0;
  let slowT = 0;
  let mph = settings.get('units') === 'mph';
  let lastSpeed = -1;
  let lastGear = null;
  let lastNitro = -1;
  let lastSpec = null;
  let redline = 7000;
  let hot = false;
  let scoreDirty = false;
  let scoreNow = 0;
  let multNow = 1;
  let bestNow = 0;
  let scoreHide = 0;
  let moneyShown = game.profile ? game.profile.money : 0;
  let moneyTarget = moneyShown;
  let moneyFrom = moneyShown;
  let moneyT = 1;
  let raceState = 'idle';
  let localRaceT = 0;
  let lastTimer = '';
  let lastRadio = null;
  let wrongOn = false;
  let wrongEvent = false; // last 'raceWrongWay' event; race.wrongWay is polled as well
  let popupI = 0;
  let chatI = 0;
  let chatOpen = false;
  let netOnline = false;
  let fpsOn = !!settings.get('showFps');
  let fpsT = 0;

  unit.textContent = mph ? 'MPH' : 'KM/H';
  moneyVal.textContent = fmtMoney(moneyShown);
  money.classList.toggle('is-off', !game.profile);
  fps.classList.toggle('is-on', fpsOn);
  tach.setScale(8000, redline);
  tach.setRpm(0);

  const apply = () => el.classList.toggle('is-hidden', hidden.size > 0);

  // ---- vehicle read-outs -----------------------------------------------------------------------
  function gearText(v) {
    const g = v.gear;
    if (typeof g === 'string') return g.slice(0, 1).toUpperCase();
    if (g < 0 || (g === 0 && v.speed < -0.5)) return 'R';
    if (g === 0) return 'N';
    return DIGITS[g] || String(g);
  }
  function nitroLevel(v) {
    const n = typeof v.nitro === 'number' ? v.nitro : typeof v.nitroLevel === 'number' ? v.nitroLevel
      : game.player && typeof game.player.nitro === 'number' ? game.player.nitro : -1;
    return n;
  }
  function setScale(v) {
    lastSpec = v.spec || null;
    const e = (lastSpec && lastSpec.engine) || {};
    redline = e.redline > 1000 ? e.redline : 7000;
    tach.setScale(Math.ceil((redline + 600) / 1000) * 1000, redline);
  }

  function tickFast(step) {
    const v = game.player && game.player.vehicle;
    if (v) {
      if ((v.spec || null) !== lastSpec) setScale(v);
      let sp = Math.round(Math.abs(v.speed) * (mph ? MPH : KMH));
      if (sp > 999) sp = 999;
      if (sp !== lastSpeed) {
        lastSpeed = sp;
        const a = (sp / 100) | 0;
        const b = ((sp / 10) | 0) % 10;
        d[0].textContent = DIGITS[a];
        d[1].textContent = DIGITS[b];
        d[2].textContent = DIGITS[sp % 10];
        d[0].className = a ? '' : 'dim';
        d[1].className = a || b ? '' : 'dim';
      }
      const rpm = v.rpm || 0;
      tach.setRpm(rpm);
      const isHot = rpm >= redline * 0.97;
      if (isHot !== hot) {
        hot = isHot;
        tach.el.classList.toggle('is-hot', hot);
      }
      const g = gearText(v);
      if (g !== lastGear) {
        lastGear = g;
        gear.textContent = g;
      }
      const n = nitroLevel(v);
      const ni = n < 0 ? -1 : Math.round(Math.min(1, n) * 100);
      if (ni !== lastNitro) {
        if ((ni < 0) !== (lastNitro < 0) || lastNitro === -1) nitro.classList.toggle('is-off', ni < 0);
        lastNitro = ni;
        if (ni >= 0) nitroFill.style.transform = SCALE_T[ni];
      }
    }

    if (scoreDirty) {
      scoreDirty = false;
      scoreVal.textContent = fmtInt(scoreNow);
      scoreMult.textContent = 'x' + multNow;
      scoreBest.textContent = bestNow > 0 ? 'BEST ' + fmtInt(bestNow) : '';
    }
    if (scoreHide > 0) {
      scoreHide -= step;
      if (scoreHide <= 0) score.classList.remove('is-on');
    }
    const sc = game.systems.score;
    if (sc && typeof sc.comboFrac === 'number' && score.classList.contains('is-on')) {
      comboFill.style.transform = SCALE_T[Math.round(Math.max(0, Math.min(1, sc.comboFrac)) * 100)];
    }

    if (moneyT < 1) {
      moneyT = Math.min(1, moneyT + step / MONEY_ANIM_S);
      moneyShown = moneyT >= 1 ? moneyTarget : Math.round(moneyFrom + (moneyTarget - moneyFrom) * (1 - (1 - moneyT) * (1 - moneyT)));
      moneyVal.textContent = fmtMoney(moneyShown);
    }

    if (raceState === 'racing') {
      const race = game.systems.race;
      localRaceT += step;
      const t = race && typeof race.time === 'number' ? Math.max(0, race.time) : localRaceT;
      const s = fmtTime(t);
      if (s !== lastTimer) timerVal.textContent = lastTimer = s;
    }
  }

  function tickSlow() {
    fillKeys(); // follows keyboard / gamepad and the gearbox setting
    const r = game.systems.audio && game.systems.audio.radio;
    if (r) {
      const idx = typeof r.index === 'number' ? r.index : -1;
      if (lastRadio !== null && idx !== lastRadio) showRadio(r, idx);
      lastRadio = idx;
    }
    const race = game.systems.race;
    const ww = raceState === 'racing' && (wrongEvent || !!(race && race.wrongWay));
    if (ww !== wrongOn) setWrong(ww);
    if (fpsOn && (fpsT += SLOW_S) >= 0.5) {
      fpsT = 0;
      const s = window.__stats || {};
      fps.textContent = `${Math.round(s.fps || 0)} FPS  ${(s.frameMs || 0).toFixed(1)} ms  ${s.drawCalls || 0} dc  ${Math.round((s.triangles || 0) / 1000)}k tri`;
    }
  }

  // ---- event views -----------------------------------------------------------------------------
  function showRadio(r, idx) {
    const st = idx >= 0 && r.stations ? r.stations[idx] : null;
    radio.children[1].textContent = st ? st.name || 'Station ' + (idx + 1) : 'Radio off';
    radio.children[2].textContent = st ? st.genre || st.tagline || st.freq || '' : '';
    restart(radio, 'is-show');
  }
  function setWrong(v) {
    wrongOn = v;
    wrong.classList.toggle('is-on', v);
  }
  function showBanner(big, small, kind) {
    banner.children[0].textContent = big;
    banner.children[1].textContent = small || '';
    banner.className = 'hud-banner hud-banner-' + (kind || 'info');
    restart(banner, 'is-show');
  }
  function popup(big, small, kind, side) {
    const p = popups[popupI++ % POPUPS];
    p.children[0].textContent = big;
    p.children[1].textContent = small;
    p.className = 'hud-popup hud-popup-' + kind + (side < 0 ? ' is-left' : side > 0 ? ' is-right' : '');
    restart(p, 'is-show');
  }
  function showCount(n) {
    count.textContent = n > 0 ? String(n) : 'GO!';
    count.className = 'hud-count' + (n > 0 ? '' : ' is-go');
    restart(count, 'is-show');
  }
  function showStartWord(text, level) {
    countSub.getAnimations?.().forEach((a) => a.cancel());
    if (!text) {
      countSub.style.opacity = '0';
      return;
    }
    countSub.textContent = text;
    countSub.style.color = level >= 2 ? START_WORD_ROCKET : level < 0 ? 'var(--bad)' : 'var(--ink)';
    const tf = 'translate(-50%,-50%)';
    countSub.animate?.([
      { opacity: 0, transform: tf + ' scale(1.9) skewX(-10deg)' },
      { opacity: 1, transform: tf + ' scale(1)', offset: 0.1 },
      { opacity: 1, transform: tf + ' scale(1)', offset: 0.8 },
      { opacity: 0, transform: tf + ' scale(.85)' },
    ], { duration: START_WORD_MS, easing: 'ease-out', fill: 'both' });
  }
  function startCombo() {
    score.classList.add('is-on');
    scoreHide = 0;
    const sc = game.systems.score;
    if (sc && typeof sc.comboFrac === 'number') return; // live value, see tickFast
    const secs = (sc && (sc.comboTimeout || sc.comboTime)) || COMBO_TIMEOUT_S;
    comboFill.style.animationDuration = secs + 's';
    restart(comboFill, 'is-run');
  }
  const isMine = (by) => by == null || by === 'player' || by === true || (typeof by === 'object' && !!by.isPlayer)
    || (game.systems.net && by === game.systems.net.id);

  on('scoreChanged', (p) => {
    scoreNow = p.score || 0;
    multNow = p.multiplier || 1;
    bestNow = p.best || 0;
    scoreDirty = true;
    if (scoreNow > 0 || p.combo > 0) startCombo();
  });
  on('nearMiss', (p) => {
    const side = p.side === 'left' || p.side < 0 ? -1 : p.side === 'right' || p.side > 0 ? 1 : 0;
    // the score system names the move (CUT, THREAD, ONCOMING ...); the distance bands are the fallback
    const label = p.label || (p.dist < 0.5 ? 'PAINT SWAP' : p.dist < 1.1 ? 'CLOSE CALL' : 'NEAR MISS');
    popup('+' + fmtInt(p.points || 0), p.combo > 1 ? label + '  x' + p.combo : label, p.dist < 0.5 ? 'hot' : 'score', side);
    startCombo();
  });
  on('comboEnded', (p) => {
    if (p.reason === 'crash') showBanner('COMBO LOST', fmtInt(p.score || 0) + ' points gone', 'bad');
    else if (p.banked > 0) showBanner('BANKED', '+' + fmtInt(p.banked), 'good');
    comboFill.classList.remove('is-run');
    scoreHide = SCORE_LINGER_S;
  });
  on('moneyChanged', (p) => {
    moneyFrom = moneyShown;
    moneyTarget = p.money;
    moneyT = 0;
    money.classList.remove('is-off');
    if (p.delta) {
      moneyDelta.textContent = (p.delta > 0 ? '+' : '-') + fmtMoney(Math.abs(p.delta));
      moneyDelta.className = p.delta > 0 ? 'good' : 'bad';
      restart(moneyDelta, 'is-show');
    }
  });
  on('discovery', (p) => {
    const f = postcard.firstChild;
    f.children[1].textContent = p.name || 'Landmark';
    f.children[2].textContent = p.total ? `${p.count} of ${p.total} postcards` : '';
    postcard.lastChild.textContent = p.reward ? '+' + fmtMoney(p.reward) : '';
    restart(postcard, 'is-show');
    coach.pause(); // the discovery card needs the room of the tip line
  });
  on('areaChanged', (p) => {
    if (!p || !p.name) return;
    if (raceState === 'intro' || raceState === 'countdown') return; // the route card and the lights own the top centre
    area.children[0].textContent = p.name;
    area.children[1].textContent = p.city && p.city !== p.name ? p.city : 'Now entering';
    restart(area, 'is-show');
  });
  on('streetChanged', (p) => {
    const name = (p && p.name) || '';
    street.firstChild.textContent = name;
    street.classList.toggle('is-on', !!name);
  });
  on('boost', () => restart(nitro, 'is-boost'));

  on('raceState', (p) => {
    raceState = p.state;
    el.dataset.race = p.state;
    const race = game.systems.race;
    if (p.state === 'intro' || p.state === 'countdown') {
      const laps = (race && (race.laps || (race.route && race.route.laps))) || 1;
      lapVal.textContent = '1/' + laps;
      timerVal.textContent = lastTimer = '0:00.00';
      splitVal.textContent = '';
      itemName.textContent = '';
      item.classList.remove('is-on');
      const n = race && race.racers ? race.racers.length : 1;
      posNum.textContent = String(n);
      posSuf.textContent = ordinal(n);
      posOf.textContent = '/' + n;
    } else if (p.state === 'racing') localRaceT = 0;
    if (p.state !== 'racing') {
      wrongEvent = false;
      setWrong(false);
    }
  });
  on('raceCountdown', (p) => showCount(p.n));
  on('raceStartBoost', (p) => showStartWord(p.text, p.level | 0));
  on('racePosition', (p) => {
    posNum.textContent = String(p.pos);
    posSuf.textContent = ordinal(p.pos);
    posOf.textContent = '/' + p.of;
    restart(pos, 'is-bump');
  });
  on('raceLap', (p) => {
    lapVal.textContent = Math.min(p.lap, p.laps) + '/' + p.laps;
    if (p.lapTime > 0) {
      const isBest = p.best > 0 && p.lapTime <= p.best + 1e-3;
      splitVal.textContent = 'LAP ' + fmtTime(p.lapTime) + (isBest ? '  BEST' : '');
      splitVal.className = 'hud-split' + (isBest ? ' good' : '');
      restart(splitVal, 'is-show');
    }
    if (p.laps > 1 && p.lap === p.laps) showBanner('FINAL LAP', '', 'info');
  });
  on('raceCheckpoint', (p) => {
    // `delta` (gap to the best run, negative = ahead) wins; otherwise `split` is the clock at the checkpoint
    if (typeof p.delta === 'number') {
      splitVal.textContent = (p.delta <= 0 ? '-' : '+') + Math.abs(p.delta).toFixed(2);
      splitVal.className = 'hud-split' + (p.delta <= 0 ? ' good' : '');
    } else if (typeof p.split === 'number') {
      splitVal.textContent = `CP ${p.i}/${p.of}  ${fmtTime(p.split)}`;
      splitVal.className = 'hud-split good';
    } else return;
    restart(splitVal, 'is-show');
  });
  on('raceFinish', (p) => {
    wrongEvent = false;
    setWrong(false);
    if (typeof p.time === 'number') timerVal.textContent = lastTimer = fmtTime(p.time);
    showBanner('FINISH', p.pos ? p.pos + ordinal(p.pos) + ' PLACE' : '', p.pos === 1 ? 'good' : 'info');
  });
  on('raceWrongWay', (p) => {
    wrongEvent = !!(p && p.on);
    setWrong(wrongEvent && raceState === 'racing');
  });
  on('itemGot', (p) => {
    if (!isMine(p.by)) return;
    itemName.textContent = String(p.item || '').replace(/[_-]+/g, ' ').toUpperCase();
    item.classList.add('is-on');
    restart(item, 'is-bump');
  });
  on('itemUsed', (p) => {
    if (isMine(p.by)) item.classList.remove('is-on');
  });

  on('netState', (p) => {
    netOnline = p.state === 'online';
    players.classList.toggle('is-on', netOnline || p.state === 'connecting');
    const code = p.room && typeof p.room === 'object' ? p.room.code : p.room;
    roomTag.textContent = p.state === 'connecting' ? 'CONNECTING…' : code ? 'ROOM ' + code : 'ONLINE';
    if (!netOnline) {
      closeChat();
      if (p.state === 'offline') for (const row of playerRows) row.classList.remove('is-on');
    }
  });
  on('netPlayers', (p) => {
    const list = (p && p.players) || [];
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const row = playerRows[i];
      const pl = list[i];
      row.classList.toggle('is-on', !!pl);
      if (!pl) continue;
      const c = pl.color;
      row.children[0].style.background = typeof c === 'number' ? '#' + c.toString(16).padStart(6, '0') : c || '';
      row.children[1].textContent = pl.name || 'Driver';
      row.children[2].textContent = pl.ping != null ? Math.round(pl.ping) + ' ms' : '';
    }
  });
  function chatLine(name, text) {
    const line = chatLines[chatI++ % CHAT_LINES];
    line.children[0].textContent = name ? name + ' ' : '';
    line.children[1].textContent = text;
    chatFeed.appendChild(line); // newest last
    restart(line, 'is-show');
  }
  on('netChat', (p) => chatLine(p.name || 'Driver', String(p.text || '').slice(0, CHAT_MAX_LEN)));
  on('netPlayerJoined', (p) => chatLine('', (p.name || 'A driver') + ' joined the room'));
  on('netPlayerLeft', (p) => chatLine('', (p.name || 'A driver') + ' left'));

  on('settingsChanged', (p) => {
    if (p.key === 'units') {
      mph = p.value === 'mph';
      unit.textContent = mph ? 'MPH' : 'KM/H';
      lastSpeed = -1;
    } else if (p.key === 'showFps') {
      fpsOn = !!p.value;
      fps.classList.toggle('is-on', fpsOn);
    } else if (p.key === 'showMinimap') minimap.classList.toggle('is-off', p.value === false);
  });
  minimap.classList.toggle('is-off', settings.get('showMinimap') === false);

  // ---- chat input ------------------------------------------------------------------------------
  function openChat() {
    chatOpen = true;
    chat.classList.add('is-typing');
    game.input.block('chat');
    chatInput.value = '';
    chatInput.focus();
  }
  function closeChat() {
    if (!chatOpen) return;
    chatOpen = false;
    chat.classList.remove('is-typing');
    game.input.unblock('chat');
    chatInput.blur();
  }
  chatInput.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.code === 'Enter' || e.code === 'NumpadEnter') {
      const text = chatInput.value.trim();
      if (text) game.systems.net?.sendChat?.(text);
      closeChat();
    } else if (e.code === 'Escape') closeChat();
  });
  chatInput.addEventListener('blur', closeChat);

  function maybeHints() {
    if (hidden.size || game.mode !== 'roam') return;
    coach.start();
  }
  function endHints() {
    coach.stop();
  }

  return {
    el,
    get visible() {
      return hidden.size === 0;
    },
    setMode(mode) {
      el.dataset.mode = mode;
      fillKeys();
      if (mode !== 'roam') endHints();
      this.setHidden('mode', mode !== 'roam' && mode !== 'race');
    },
    setHidden(reason, v) {
      if (v) hidden.add(reason);
      else hidden.delete(reason);
      apply();
      if (hidden.size) closeChat();
      else maybeHints();
    },
    toggleUser() {
      this.setHidden('user', !hidden.has('user'));
    },
    /** Keys while driving with no screen open. Returns true when the key was used. */
    onKey(code) {
      if (hidden.size || !netOnline || !CHAT_CODES.includes(code)) return false;
      openChat();
      return true;
    },
    update(dt) {
      if (hidden.size) return;
      if (game.input?.pressed('gearbox')) toggleGearbox();
      if (game.input?.pressed('trafficLevel')) cycleTraffic();
      coach.update(dt);
      fastT += dt;
      if (fastT >= 1 / FAST_HZ) {
        tickFast(fastT);
        fastT = 0;
      }
      slowT += dt;
      if (slowT >= SLOW_S) {
        slowT = 0;
        tickSlow();
      }
    },
    dispose() {
      coach.dispose();
      closeChat();
      for (const off of offs) off();
      el.remove();
    },
  };
}
