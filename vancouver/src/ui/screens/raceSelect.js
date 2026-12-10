// Grand Prix select screen: cups and single races as cards with a route map drawn from the path,
// city, length, laps, difficulty, landmarks and the best time; options: speed class, laps,
// opponents, time trial. Registered by src/race/race.js on 'booted' (ui.open('raceSelect', {routeId?})).
import { h, svg, clear, fmtTime } from '../widgets/dom.js';
import { menuItem, toggleRow, selectRow, sliderRow, sectionLabel } from '../widgets/controls.js';
import { screenFrame } from '../widgets/layout.js';

const OPTS_KEY = 'vansim.raceOpts.v1';
const CLASSES = [
  { value: 'street', label: 'Street  ·  150 km/h' },
  { value: 'sport', label: 'Sport  ·  195 km/h' },
  { value: 'unlimited', label: 'Unlimited  ·  250 km/h' },
];
const U = (n) => `calc(var(--u, 1px) * ${n})`;

const CSS = `
.scr-raceSelect .rs-wrap{display:flex;gap:${U(22)};height:100%;min-height:0}
.scr-raceSelect .rs-list{flex:0 0 ${U(430)};overflow-y:auto;padding:${U(4)} ${U(14)} ${U(4)} ${U(4)};min-height:0}
.scr-raceSelect .rs-side{flex:1 1 auto;display:flex;flex-direction:column;gap:${U(8)};min-width:0;min-height:0}
.scr-raceSelect .rs-card{display:flex;align-items:center;gap:${U(12)};margin:${U(5)} 0;padding:${U(7)} ${U(12)};
  background:linear-gradient(100deg,rgba(20,28,56,.96),rgba(11,16,32,.9));border-left:${U(6)} solid rgba(255,255,255,.18);
  transform:skewX(-8deg);cursor:pointer;transition:transform .08s,border-color .08s}
.scr-raceSelect .rs-card>*{transform:skewX(8deg)}
.scr-raceSelect .rs-card.is-focus{border-left-color:#ffc400;background:linear-gradient(100deg,#ffc400,#ff9d00);color:#0b1020;transform:skewX(-8deg) translateX(${U(8)})}
.scr-raceSelect .rs-card.is-locked{opacity:.45}
.scr-raceSelect .rs-card.rs-cup{border-left-color:#3fd0ff}
.scr-raceSelect .rs-thumb{flex:0 0 ${U(64)};height:${U(48)}}
.scr-raceSelect .rs-thumb svg,.scr-raceSelect .rs-map svg{width:100%;height:100%;display:block}
.scr-raceSelect .rs-thumb polyline,.scr-raceSelect .rs-thumb polygon{fill:none;stroke:currentColor;stroke-width:5;stroke-linejoin:round;stroke-linecap:round;vector-effect:non-scaling-stroke}
.scr-raceSelect .rs-thumb polyline,.scr-raceSelect .rs-thumb polygon{stroke-width:2.2}
.scr-raceSelect .rs-cname{font:italic 800 ${U(23)}/1.05 var(--f-display,"Barlow Condensed",sans-serif);text-transform:uppercase;letter-spacing:.02em}
.scr-raceSelect .rs-csub{font:600 ${U(13.5)}/1.25 var(--f-text,"Barlow Semi Condensed",sans-serif);letter-spacing:.06em;opacity:.85;text-transform:uppercase}
.scr-raceSelect .rs-cbest{margin-left:auto;text-align:right;font:700 ${U(15)}/1.2 var(--f-digital,monospace);white-space:nowrap}
.scr-raceSelect .rs-cbest small{display:block;font:600 ${U(10.5)}/1.2 var(--f-text,sans-serif);letter-spacing:.14em;opacity:.75}
.scr-raceSelect .rs-detail{display:flex;gap:${U(16)};background:linear-gradient(180deg,rgba(20,28,56,.94),rgba(11,16,32,.9));
  border-top:${U(4)} solid #ffc400;padding:${U(10)} ${U(14)};flex:0 0 auto}
.scr-raceSelect .rs-map{flex:0 0 ${U(270)};height:${U(184)};background:rgba(4,7,18,.75);border:${U(2)} solid rgba(255,255,255,.14)}
.scr-raceSelect .rs-map .rs-line{fill:none;stroke:#ffc400;stroke-width:3.2;stroke-linejoin:round;stroke-linecap:round;vector-effect:non-scaling-stroke}
.scr-raceSelect .rs-map .rs-shadow{fill:none;stroke:#000;stroke-opacity:.55;stroke-width:7;stroke-linejoin:round;vector-effect:non-scaling-stroke}
.scr-raceSelect .rs-map .rs-start{fill:#fff;stroke:#0b1020;stroke-width:1.5;vector-effect:non-scaling-stroke}
.scr-raceSelect .rs-map .rs-lm{fill:#3fd0ff;stroke:#0b1020;stroke-width:1;vector-effect:non-scaling-stroke}
.scr-raceSelect .rs-info{flex:1 1 auto;min-width:0;color:#fff}
.scr-raceSelect .rs-kick{font:italic 700 ${U(15)}/1 var(--f-display,sans-serif);letter-spacing:.2em;color:#ffc400;text-transform:uppercase}
.scr-raceSelect .rs-name{font:italic 900 ${U(34)}/1.02 var(--f-display,sans-serif);text-transform:uppercase;text-shadow:${U(3)} ${U(3)} 0 #000;margin:${U(2)} 0 ${U(4)}}
.scr-raceSelect .rs-facts{display:flex;flex-wrap:wrap;gap:${U(4)} ${U(16)};font:600 ${U(15)}/1.3 var(--f-text,sans-serif);letter-spacing:.07em;text-transform:uppercase}
.scr-raceSelect .rs-facts b{color:#ffc400;font-weight:700}
.scr-raceSelect .rs-desc{font:500 ${U(14.5)}/1.35 var(--f-text,sans-serif);opacity:.9;margin-top:${U(5)};max-height:${U(40)};overflow:hidden}
.scr-raceSelect .rs-lms{font:600 ${U(13)}/1.4 var(--f-text,sans-serif);color:#9fe4ff;margin-top:${U(5)};max-height:${U(36)};overflow:hidden}
.scr-raceSelect .rs-stars{letter-spacing:.12em;color:#ffc400}
.scr-raceSelect .rs-stars i{color:rgba(255,255,255,.25);font-style:normal}
.scr-raceSelect .rs-opts{flex:1 1 auto;min-height:0;overflow-y:auto;padding-right:${U(6)}}
`;

function loadOpts() {
  const def = { speedClass: 'sport', laps: 0, aiCount: 7, timeTrial: false, difficulty: 'normal' };
  try {
    return { ...def, ...(JSON.parse(localStorage.getItem(OPTS_KEY) || '{}') || {}) };
  } catch {
    return def;
  }
}
function saveOpts(o) {
  try {
    localStorage.setItem(OPTS_KEY, JSON.stringify(o));
  } catch { /* storage unavailable */ }
}

/** Route outline as SVG (north up; x east, z south map straight onto SVG x / y). */
export function routeMap(route, { marks = false, step = 3 } = {}) {
  const b = route.bounds;
  const w = Math.max(b.maxX - b.minX, 1);
  const hgt = Math.max(b.maxZ - b.minZ, 1);
  const pad = Math.max(w, hgt) * 0.08;
  const p = route.path;
  const pts = [];
  for (let i = 0; i < p.length; i += 2 * step) pts.push((p[i] - b.minX).toFixed(0) + ',' + (p[i + 1] - b.minZ).toFixed(0));
  if (route.type !== 'circuit') pts.push((p[p.length - 2] - b.minX).toFixed(0) + ',' + (p[p.length - 1] - b.minZ).toFixed(0));
  const tag = route.type === 'circuit' ? 'polygon' : 'polyline';
  const str = pts.join(' ');
  const root = svg('svg', { viewBox: `${-pad} ${-pad} ${w + 2 * pad} ${hgt + 2 * pad}`, preserveAspectRatio: 'xMidYMid meet' });
  if (marks) root.appendChild(svg(tag, { class: 'rs-shadow', points: str }));
  root.appendChild(svg(tag, { class: 'rs-line', points: str }));
  if (marks) {
    const r = Math.max(w, hgt) * 0.018;
    for (const lm of route.landmarkStops || []) {
      const i = Math.min(lm.i ?? 0, p.length / 2 - 1);
      root.appendChild(svg('circle', { class: 'rs-lm', cx: p[2 * i] - b.minX, cy: p[2 * i + 1] - b.minZ, r }));
    }
    // start: an arrow head pointing along the first metres
    const sx = route.start.x - b.minX;
    const sy = route.start.z - b.minZ;
    const deg = (route.start.yaw * 180) / Math.PI;
    const a = r * 2.4;
    root.appendChild(svg('polygon', { class: 'rs-start', points: `0,${-a} ${a * 0.75},${a * 0.8} 0,${a * 0.35} ${-a * 0.75},${a * 0.8}`, transform: `translate(${sx} ${sy}) rotate(${deg})` }));
    if (route.type !== 'circuit') {
      root.appendChild(svg('rect', { class: 'rs-start', x: p[p.length - 2] - b.minX - r, y: p[p.length - 1] - b.minZ - r, width: 2 * r, height: 2 * r }));
    }
  }
  return root;
}

const stars = (n) => h('span', { class: 'rs-stars' }, '★'.repeat(Math.max(1, Math.min(5, n | 0))), h('i', { text: '★'.repeat(5 - Math.max(1, Math.min(5, n | 0))) }));

export function register(ui, game) {
  if (!document.getElementById('rs-style')) document.head.appendChild(h('style', { id: 'rs-style', text: CSS }));
  const opts = loadOpts();
  const race = () => game.systems.race;
  let root = null;
  let listEl = null;
  let detailEl = null;
  let startBtn = null;
  let sel = null; // {cup} | {route}
  let lastFocus = null;
  const rows = [];

  const best = (id) => {
    const b = game.profile?.raceBest?.[id] ?? game.systems.profile?.raceBest?.[id];
    return b && b.time > 0 ? b : null;
  };
  const lapsFor = (route) => (route.type !== 'circuit' ? 1 : opts.laps > 0 ? opts.laps : route.laps);

  function showDetail() {
    if (!detailEl || !sel) return;
    clear(detailEl);
    const r = race();
    const cup = sel.cup;
    const route = cup ? r.routeById(cup.routes[0]) : sel.route;
    if (!route) return;
    const facts = h('div', { class: 'rs-facts' });
    const fact = (label, value) => facts.appendChild(h('span', null, label + ' ', typeof value === 'string' ? h('b', { text: value }) : value));
    let name;
    let kick;
    let desc;
    let lms;
    if (cup) {
      const routes = cup.routes.map((id) => r.routeById(id)).filter(Boolean);
      kick = `Cup · ${routes.length} races · points 15-12-10-8-6-4-2-1`;
      name = cup.name;
      fact('Total', (routes.reduce((a, x) => a + x.lengthM * lapsFor(x), 0) / 1000).toFixed(1) + ' km');
      fact('Opponents', String(opts.aiCount));
      desc = routes.map((x, i) => `${i + 1}. ${x.name}`).join('   ');
      lms = 'First race: ' + route.name + ' (' + route.city + ')';
    } else {
      kick = `${route.type === 'circuit' ? 'Circuit' : 'Sprint'} · ${route.city}`;
      name = route.name;
      fact('Length', (route.lengthM / 1000).toFixed(1) + ' km');
      fact('Laps', String(lapsFor(route)));
      fact('Difficulty', stars(route.difficulty));
      const b = best(route.id);
      fact('Best', b ? fmtTime(b.time) + (b.pos ? `  (P${b.pos})` : '') : '-:--.--');
      desc = route.description || '';
      const stops = (route.landmarkStops || []).map((x) => x.name.replace(/\s*\(.*\)$/, ''));
      lms = (stops.length ? stops : (route.landmarks || []).map((id) => String(id).replace(/_/g, ' '))).join('  ·  ');
      if (route.available === false) desc = 'This route lies outside the map area of this build.';
    }
    detailEl.append(
      h('div', { class: 'rs-map' }, routeMap(route, { marks: true })),
      h('div', { class: 'rs-info' }, h('div', { class: 'rs-kick', text: kick }), h('div', { class: 'rs-name', text: name }), facts,
        h('div', { class: 'rs-desc', text: desc }), h('div', { class: 'rs-lms', text: lms })));
    if (startBtn) startBtn.setLabel(cup ? 'Start Cup' : opts.timeTrial ? 'Start Time Trial' : 'Start Race');
  }

  function start() {
    const r = race();
    if (!r || !sel) return;
    const o = { speedClass: opts.speedClass, aiCount: opts.aiCount, timeTrial: opts.timeTrial && !sel.cup, difficulty: opts.difficulty };
    if (opts.laps > 0) o.laps = opts.laps;
    const route = sel.cup ? r.routeById(sel.cup.routes[0]) : sel.route;
    if (!route || route.available === false) {
      ui.toast('That route is outside the map area of this build', { kind: 'bad' });
      return;
    }
    saveOpts(opts);
    ui.closeAll();
    const net = r.plugins?.net;
    if (net?.active?.()) {
      if (!net.hostStart(route.id, o)) ui.toast('Only the host can start a race', { kind: 'bad' });
      return;
    }
    if (sel.cup) r.startCup(sel.cup.id, o);
    else r.start(route.id, o);
  }

  function card(kind, item, route) {
    const r = race();
    const locked = route?.available === false;
    const b = kind === 'route' ? best(item.id) : null;
    const sub = kind === 'cup'
      ? `${item.routes.length} races · ${item.routes.map((id) => r.routeById(id)?.city).filter((c, i, a) => c && a.indexOf(c) === i).slice(0, 3).join(', ')}`
      : `${item.city} · ${(item.lengthM / 1000).toFixed(1)} km · ${item.type === 'circuit' ? item.laps + ' laps' : 'sprint'}`;
    const el = h('div', { class: 'rs-card' + (kind === 'cup' ? ' rs-cup' : '') + (locked ? ' is-locked' : ''), data: { nav: true, hint: locked ? 'Outside the map area of this build.' : kind === 'cup' ? 'Three or four races in a row. Points decide the podium.' : item.description } },
      h('div', { class: 'rs-thumb' }, route ? routeMap(route, { step: 8 }) : null),
      h('div', null, h('div', { class: 'rs-cname', text: item.name }), h('div', { class: 'rs-csub', text: sub })),
      kind === 'route' ? h('div', { class: 'rs-cbest' }, h('small', { text: locked ? 'LOCKED' : 'BEST' }), b ? fmtTime(b.time) : '-:--.--') : null);
    el._sel = kind === 'cup' ? { cup: item } : { route: item };
    el.addEventListener('click', () => {
      sel = el._sel;
      showDetail();
      if (locked) ui.toast('That route is outside the map area of this build', { kind: 'bad' });
      else start();
    });
    return el;
  }

  function build(params) {
    const r = race();
    clear(listEl);
    if (!r || !r.routes.length) {
      listEl.appendChild(h('div', { class: 'rs-csub', text: 'No race routes found (data/routes.json is missing).' }));
      return;
    }
    let focus = null;
    listEl.appendChild(sectionLabel('Cups'));
    for (const c of r.cups) {
      const first = r.routeById(c.routes.find((id) => r.routeById(id)?.available !== false) || c.routes[0]);
      listEl.appendChild(card('cup', c, first));
    }
    listEl.appendChild(sectionLabel('Single races'));
    const sorted = r.routes.slice().sort((a, b) => (a.available === false) - (b.available === false) || a.difficulty - b.difficulty || a.lengthM - b.lengthM);
    for (const x of sorted) {
      const el = listEl.appendChild(card('route', x, x));
      if (params?.routeId === x.id || (!focus && !params?.routeId && x.available !== false)) focus = el;
    }
    if (focus) {
      focus.dataset.navDefault = '';
      sel = focus._sel;
      ui.setFocus?.(focus);
    }
    showDetail();
  }

  ui.registerScreen('raceSelect', {
    pausesGame: true,
    hidesHud: true,
    dim: true,
    create(el) {
      root = el;
      root.classList.add('scr-raceSelect');
      const frame = screenFrame({ title: 'Grand Prix', kicker: 'Race select', wide: true,
        prompts: [{ key: 'move', label: 'Select' }, { key: 'adjust', label: 'Change' }, { key: 'accept', label: 'Race' }, { key: 'back', label: 'Back' }] });
      listEl = h('div', { class: 'rs-list ui-scroll' });
      detailEl = h('div', { class: 'rs-detail' });
      const refresh = () => {
        saveOpts(opts);
        showDetail();
      };
      rows.push(
        selectRow({ label: 'Speed class', hint: 'Scales every car: small cars stay competitive in each class.', options: CLASSES, get: () => opts.speedClass, set: (v) => { opts.speedClass = v; refresh(); } }),
        selectRow({ label: 'Laps', hint: 'Circuits only. Sprints always run once.', options: [{ value: 0, label: 'Route default' }, 1, 2, 3, 4, 5].map((v) => (typeof v === 'number' ? { value: v, label: String(v) } : v)), get: () => opts.laps, set: (v) => { opts.laps = v; refresh(); } }),
        selectRow({ label: 'Rivals', hint: 'How hard the other drivers push: braking points, corner speed, how closely the pack stays together.', options: [{ value: 'easy', label: 'Easy' }, { value: 'normal', label: 'Normal' }, { value: 'hard', label: 'Hard' }], get: () => opts.difficulty || 'normal', set: (v) => { opts.difficulty = v; refresh(); } }),
        sliderRow({ label: 'Opponents', hint: 'Rival drivers on the grid.', min: 0, max: 7, step: 1, get: () => opts.aiCount, set: (v) => { opts.aiCount = v; refresh(); }, format: (v) => String(v) }),
        toggleRow({ label: 'Time trial', hint: 'Alone against the clock and the ghost of your best run.', get: () => opts.timeTrial, set: (v) => { opts.timeTrial = v; refresh(); } }));
      startBtn = menuItem({ big: true, label: 'Start Race', hint: 'Lights out and away.', onSelect: start });
      const optsEl = h('div', { class: 'rs-opts ui-scroll' }, sectionLabel('Options'), rows, startBtn);
      frame.body.appendChild(h('div', { class: 'rs-wrap' }, listEl, h('div', { class: 'rs-side' }, detailEl, optsEl)));
      root.appendChild(frame.el);
    },
    onShow(params, info) {
      if (info?.resumed) {
        showDetail();
        return;
      }
      build(params);
      for (const row of rows) row.refresh?.();
    },
    update() {
      // the detail panel follows the focused card
      const f = root && root.querySelector('.rs-card.is-focus');
      if (f && f !== lastFocus) {
        lastFocus = f;
        sel = f._sel;
        showDetail();
      }
    },
    onBack() {
      return false;
    },
  });
}
