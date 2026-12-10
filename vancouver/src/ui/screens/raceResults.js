// Race results: animated standings, time / best lap / reward, cup table and podium, and
// retry / next race / quit. Opened by src/race/race.js with race.results as params:
//   {routeName, pos, of, time, bestLap, lapTimes, results:[{pos, name, time, isPlayer, bestLap, car, estimated, points?}],
//    reward, newBest, prevBest, timeTrial, laps, cup?: {name, index, count, done, standings:[{pos, name, points, isPlayer}], bonus},
//    net?: true}
import { h, clear, fmtTime, fmtMoney } from '../widgets/dom.js';
import { menuItem } from '../widgets/controls.js';
import { screenFrame } from '../widgets/layout.js';

const U = (n) => `calc(var(--u, 1px) * ${n})`;
const ORD = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];

const CSS = `
.scr-raceResults .rr-wrap{display:flex;gap:${U(26)};height:100%;min-height:0}
.scr-raceResults .rr-table{flex:1 1 58%;min-width:0;overflow:hidden}
.scr-raceResults .rr-side{flex:1 1 42%;min-width:0;min-height:0;display:flex;flex-direction:column;gap:${U(8)};overflow:hidden}
.scr-raceResults .rr-row{display:flex;align-items:center;gap:${U(12)};margin:${U(5)} 0;padding:${U(6)} ${U(16)};height:${U(40)};
  background:linear-gradient(100deg,rgba(20,28,56,.96),rgba(11,16,32,.88));border-left:${U(6)} solid rgba(255,255,255,.2);
  transform:skewX(-8deg) translateX(-110%);opacity:0;animation:rr-in .32s cubic-bezier(.2,.9,.3,1) forwards;color:#fff}
.scr-raceResults .rr-row>*{transform:skewX(8deg)}
.scr-raceResults .rr-row.rr-me{background:linear-gradient(100deg,#ffc400,#ff9d00);color:#0b1020;border-left-color:#fff}
.scr-raceResults .rr-row.rr-p1:not(.rr-me){border-left-color:#ffc400}
@keyframes rr-in{to{transform:skewX(-8deg) translateX(0);opacity:1}}
.scr-raceResults .rr-pos{flex:0 0 ${U(52)};font:italic 900 ${U(30)}/1 var(--f-display,"Barlow Condensed",sans-serif)}
.scr-raceResults .rr-name{flex:1 1 auto;min-width:0;font:italic 800 ${U(23)}/1.05 var(--f-display,sans-serif);text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.scr-raceResults .rr-name small{display:block;font:600 ${U(11.5)}/1.2 var(--f-text,sans-serif);letter-spacing:.08em;opacity:.75;font-style:normal}
.scr-raceResults .rr-time{flex:0 0 auto;font:700 ${U(19)}/1 var(--f-digital,monospace);white-space:nowrap}
.scr-raceResults .rr-pts{flex:0 0 ${U(52)};text-align:right;font:italic 800 ${U(20)}/1 var(--f-display,sans-serif)}
.scr-raceResults .rr-big{background:linear-gradient(180deg,rgba(20,28,56,.94),rgba(11,16,32,.9));border-top:${U(4)} solid #ffc400;padding:${U(8)} ${U(16)};color:#fff}
.scr-raceResults .rr-place{font:italic 900 ${U(58)}/0.95 var(--f-display,sans-serif);color:#ffc400;text-shadow:${U(4)} ${U(4)} 0 #000}
.scr-raceResults .rr-place small{font-size:${U(22)};color:#fff;margin-left:${U(10)}}
.scr-raceResults .rr-kv{display:flex;justify-content:space-between;align-items:baseline;font:600 ${U(14)}/1.3 var(--f-text,sans-serif);letter-spacing:.1em;text-transform:uppercase;border-bottom:${U(1)} solid rgba(255,255,255,.12)}
.scr-raceResults .rr-kv b{font:700 ${U(17)}/1.3 var(--f-digital,monospace);letter-spacing:0;color:#fff}
.scr-raceResults .rr-route{font:italic 800 ${U(19)}/1.1 var(--f-display,"Barlow Condensed",sans-serif);letter-spacing:.06em;text-transform:uppercase;color:#fff;margin:${U(2)} 0 ${U(6)};overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.scr-raceResults .rr-time .rr-est{font:600 ${U(10.5)}/1 var(--f-text,sans-serif);letter-spacing:.1em;opacity:.7;margin-right:${U(3)}}
.scr-raceResults .rr-kv b.rr-good{color:#7dff9a}
.scr-raceResults .rr-kv b.rr-money{color:#ffc400}
.scr-raceResults .rr-flag{display:inline-block;background:#ffc400;color:#0b1020;font:italic 800 ${U(15)}/1 var(--f-display,sans-serif);letter-spacing:.12em;padding:${U(4)} ${U(10)};transform:skewX(-10deg);margin-top:${U(6)}}
.scr-raceResults .rr-cup{font:600 ${U(12.5)}/1.28 var(--f-text,sans-serif);letter-spacing:.06em;color:#fff}
.scr-raceResults .rr-cup div{display:flex;justify-content:space-between;padding:0 ${U(4)}}
.scr-raceResults .rr-cup div.rr-me{color:#ffc400;font-weight:700}
.scr-raceResults .rr-cup div.rr-flag{display:inline-block;padding:${U(4)} ${U(10)};margin-bottom:${U(2)}}
.scr-raceResults .rr-cup h3{font:italic 800 ${U(15)}/1.25 var(--f-display,sans-serif);letter-spacing:.14em;color:#3fd0ff;margin:0;text-transform:uppercase}
.scr-raceResults .rr-btns{margin-top:auto;flex:0 0 auto}
`;

export function register(ui, game) {
  if (!document.getElementById('rr-style')) document.head.appendChild(h('style', { id: 'rr-style', text: CSS }));
  const race = () => game.systems.race;
  let frame = null;
  let tableEl = null;
  let sideEl = null;
  let moneyEl = null;
  let moneyTarget = 0;
  let moneyShown = 0;
  let age = 0;

  function quit() {
    ui.closeAll();
    race()?.abort?.();
    if (game.mode === 'race') game.setMode('roam');
  }

  function build(res) {
    clear(tableEl);
    clear(sideEl);
    age = 0;
    const cup = res.cup;
    frame.setTitle(cup && cup.done ? cup.name + ' · Final' : res.timeTrial ? 'Time Trial' : 'Results');
    const winner = res.results[0];
    res.results.forEach((r, i) => {
      const gap = i === 0 || !winner ? fmtTime(r.time) : '+' + (r.time - winner.time).toFixed(2);
      tableEl.appendChild(h('div', { class: 'rr-row' + (r.isPlayer ? ' rr-me' : '') + (i === 0 ? ' rr-p1' : ''), style: { animationDelay: 0.25 + i * 0.11 + 's' } },
        h('span', { class: 'rr-pos', text: String(r.pos) }),
        h('span', { class: 'rr-name' }, r.name, h('small', { text: (r.car || (r.isRemote ? 'Online player' : '')) + (r.bestLap && res.laps > 1 ? '   best lap ' + fmtTime(r.bestLap) : '') })),
        h('span', { class: 'rr-time' }, r.estimated ? h('small', { class: 'rr-est', text: 'EST ' }) : null, gap), // still on track: projected time
        cup ? h('span', { class: 'rr-pts', text: '+' + (r.points ?? 0) }) : null));
    });

    const kv = (k, v, cls) => h('div', { class: 'rr-kv' }, h('span', { text: k }), h('b', { class: cls || '', text: v }));
    moneyTarget = (res.reward || 0) + (cup?.bonus || 0);
    moneyShown = 0;
    moneyEl = h('b', { class: 'rr-money', text: fmtMoney(0) });
    const big = h('div', { class: 'rr-big' },
      h('div', { class: 'rr-place' }, ORD[res.pos] || res.pos + 'th', h('small', { text: 'of ' + res.of })),
      h('div', { class: 'rr-route', text: res.routeName }),
      kv('Time', fmtTime(res.time)),
      res.bestLap && res.laps > 1 ? kv('Best lap', fmtTime(res.bestLap)) : null,
      res.prevBest ? kv('Previous best', fmtTime(res.prevBest)) : null,
      h('div', { class: 'rr-kv' }, h('span', { text: cup?.bonus ? 'Prize + cup bonus' : 'Prize money' }), moneyEl),
      res.newBest ? h('div', { class: 'rr-flag', text: 'NEW BEST TIME' }) : null);
    sideEl.appendChild(big);

    if (cup) {
      const box = h('div', { class: 'rr-big rr-cup' }, h('h3', { text: cup.done ? 'Final standings' : `${cup.name} · after race ${cup.index + 1} of ${cup.count}` }));
      cup.standings.slice(0, 8).forEach((s) => box.appendChild(h('div', { class: s.isPlayer ? 'rr-me' : '' },
        h('span', { text: `${s.pos}.  ${s.name}` }), h('span', { text: s.points + ' pts' }))));
      if (cup.done) {
        const mine = cup.standings.find((s) => s.isPlayer);
        box.appendChild(h('div', { class: 'rr-flag', text: mine && mine.pos <= 3 ? `PODIUM · ${ORD[mine.pos].toUpperCase()} OVERALL` : 'CUP COMPLETE' }));
      }
      sideEl.appendChild(box);
    }

    const btns = h('div', { class: 'rr-btns ui-menu' });
    if (res.net) {
      btns.appendChild(menuItem({ big: true, label: 'Back to Free Roam', hint: 'The host can start the next race.', onSelect: quit }));
    } else {
      if (cup && !cup.done) btns.appendChild(menuItem({ big: true, label: 'Next Race', hint: 'On to the next round of the cup.', onSelect: () => { ui.closeAll(); race()?.nextCupRace?.(); } }));
      if (!cup) btns.appendChild(menuItem({ big: true, label: 'Retry', hint: 'Back to the starting grid.', onSelect: () => { ui.closeAll(); race()?.restart?.(); } }));
      if (!cup || cup.done) btns.appendChild(menuItem({ label: 'Race Select', hint: 'Pick another route or cup.', onSelect: () => { quit(); ui.open('raceSelect'); } }));
      btns.appendChild(menuItem({ label: cup && !cup.done ? 'Abandon Cup' : 'Quit to Free Roam', hint: 'Drive away from the finish line.', onSelect: quit }));
    }
    sideEl.appendChild(btns);
    btns.firstChild.dataset.navDefault = '';
    ui.setFocus?.(btns.firstChild);
  }

  ui.registerScreen('raceResults', {
    pausesGame: false, // the rest of the field keeps racing to the line behind the board
    hidesHud: true,
    dim: true,
    closable: false,
    rememberFocus: false,
    create(root) {
      root.classList.add('scr-raceResults');
      frame = screenFrame({ title: 'Results', kicker: 'Grand Prix', wide: true, prompts: [{ key: 'move', label: 'Select' }, { key: 'accept', label: 'OK' }] });
      tableEl = h('div', { class: 'rr-table' });
      sideEl = h('div', { class: 'rr-side' });
      frame.body.appendChild(h('div', { class: 'rr-wrap' }, tableEl, sideEl));
      root.appendChild(frame.el);
    },
    onShow(params, info) {
      if (info?.resumed) return;
      const res = params || race()?.results;
      if (!res || !res.results) {
        ui.close('raceResults');
        return;
      }
      build(res);
    },
    update(dt) {
      age += dt;
      if (moneyEl && moneyShown < moneyTarget && age > 0.8) {
        moneyShown = Math.min(moneyTarget, moneyShown + Math.max(20, moneyTarget * dt * 0.9));
        moneyEl.textContent = '+' + fmtMoney(moneyShown);
        if (moneyShown < moneyTarget && Math.floor(age * 12) !== Math.floor((age - dt) * 12)) ui.sound?.('tick');
      }
    },
    onBack() {
      return true; // leave through the buttons
    },
  });
}
