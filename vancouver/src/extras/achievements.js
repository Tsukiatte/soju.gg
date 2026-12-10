// Achievements and the 'career' screen.
//
// Every achievement is driven by existing events, profile stats or public system state:
//   profile.stats (distanceKm, topSpeedKmh, nearMisses), profile.discovered, events nearMiss / comboEnded /
//   raceFinish / teleport / photoTaken, vehicle.drifting, sky.time / sky.night / sky.weather,
//   game.places.areaAt() (municipality), game.systems.landmarks (positions of the curio spots).
// Counters that the profile does not keep live in the extras store (store.data.c / store.data.munis).
// Unlocks pay a cash reward through profile.addMoney(reward, 'achievement'), show a compact toast with
// the 'good' UI sound and emit 'achievement' {id, name, reward}. Toasts wait while a race is running
// or the game is in the menu.
//
//   const ach = createAchievements(game, store, layer)
//   ach.list           definitions [{id, name, desc, reward, goal, value(ctx)}]
//   ach.isUnlocked(id) ach.progress(id) -> {value, goal, frac, unlocked}
//   ach.check()        evaluate now (also runs twice a second)
//   ach.screen         'career' screen definition
import { h, clear, fmtInt, fmtMoney } from '../ui/widgets/dom.js';
import { screenFrame } from '../ui/widgets/layout.js';
import { llToXZ } from '../core/geo.js';
import { REGIONS, regionOf, fmtDate, sectionTabs, switchSection } from './common.js';

const TICK_S = 0.5;
const TOAST_MS = 3400;
const DRIFT_COUNT_S = 0.6; // continuous drift that counts as one drift
const SEAWALL_RADIUS = 170;
const SEAWALL_WINDOW_S = 15 * 60;
const FERRY_RADIUS = 550;
const LIONS_RADIUS = 700;
const INUKSHUK_RADIUS = 260;
const SUNSET_FROM = 18.2; // sky.time hours
const SUNSET_TO = 19.8;
// Stanley Park Drive, counter-clockwise from Coal Harbour: Brockton Point, Lumberman's Arch,
// Prospect Point, Third Beach, Second Beach
const SEAWALL_LL = [[49.2995, -123.1205], [49.3080, -123.1320], [49.3127, -123.1420], [49.3030, -123.1560], [49.2930, -123.1510]];
const SKI_HILLS = [['grouse_mountain_top', 'grouse_skyride_base'], ['cypress_mountain'], ['mount_seymour']];

const fmtHours = (s) => {
  const m = Math.floor(s / 60);
  return m >= 60 ? Math.floor(m / 60) + ' h ' + (m % 60) + ' min' : m + ' min';
};
const stat = (c, k) => Number(c.p?.stats?.[k]) || 0;
const cnt = (c, k) => Number(c.s.c[k]) || 0;
const regionCount = (c, id) => {
  let n = 0;
  for (const lm of c.lms) if (regionOf(lm).id === id && c.found(lm.id)) n++;
  return n;
};
const regionTotal = (c, id) => c.lms.filter((lm) => regionOf(lm).id === id).length;
const regionDef = (id, name, desc, reward) => ({ id: 'pc_' + id, name, desc, reward, goal: (c) => regionTotal(c, id) || 1, value: (c) => regionCount(c, id) });

/** goal: number or fn(ctx); value(ctx) -> number. Unlocked when value >= goal. */
export const ACHIEVEMENTS = [
  { id: 'first_drive', name: 'Fresh Off the Ferry', desc: 'Drive your first kilometre.', reward: 500, goal: 1, value: (c) => stat(c, 'distanceKm') },
  { id: 'km_50', name: 'Lower Mainland Commuter', desc: 'Drive 50 km.', reward: 2000, goal: 50, value: (c) => stat(c, 'distanceKm') },
  { id: 'km_250', name: 'Sea to Sky Stamina', desc: 'Drive 250 km.', reward: 5000, goal: 250, value: (c) => stat(c, 'distanceKm') },
  { id: 'km_1000', name: 'Hope and Back, a Few Times', desc: 'Drive 1,000 km.', reward: 15000, goal: 1000, value: (c) => stat(c, 'distanceKm') },
  { id: 'speed_100', name: 'Keeping Up on the Lougheed', desc: 'Hit 100 km/h.', reward: 500, goal: 100, value: (c) => stat(c, 'topSpeedKmh') },
  { id: 'speed_160', name: 'Upper Levels Express', desc: 'Hit 160 km/h.', reward: 2000, goal: 160, value: (c) => stat(c, 'topSpeedKmh') },
  { id: 'speed_250', name: 'Runway Speed at YVR', desc: 'Hit 250 km/h.', reward: 6000, goal: 250, value: (c) => stat(c, 'topSpeedKmh') },
  { id: 'nm_1', name: 'Close Shave on Granville', desc: 'Your first near miss in traffic.', reward: 500, goal: 1, value: (c) => stat(c, 'nearMisses') },
  { id: 'nm_100', name: 'Rush Hour Weaver', desc: '100 near misses.', reward: 3000, goal: 100, value: (c) => stat(c, 'nearMisses') },
  { id: 'combo_10', name: 'Kingsway Ten-Chain', desc: 'Chain 10 near misses in one combo.', reward: 2500, goal: 10, value: (c) => Math.max(cnt(c, 'maxCombo'), stat(c, 'bestCombo')) },
  { id: 'combo_25', name: 'Massey Tunnel Madness', desc: 'Chain 25 near misses in one combo.', reward: 7500, goal: 25, value: (c) => Math.max(cnt(c, 'maxCombo'), stat(c, 'bestCombo')) },
  { id: 'bank_1k', name: 'Cut-Up Payday', desc: 'Bank $1,000 from one combo.', reward: 2000, goal: 1000, value: (c) => cnt(c, 'bestBank') },
  { id: 'drift_1', name: 'Sideways on Main', desc: 'Hold your first drift.', reward: 500, goal: 1, value: (c) => cnt(c, 'drifts') },
  { id: 'drift_long', name: 'Cloverleaf Carver', desc: 'Hold one drift for 4 seconds.', reward: 2500, goal: 4, value: (c) => cnt(c, 'driftBest') },
  { id: 'drift_50', name: 'Smoke Over False Creek', desc: 'Pull off 50 drifts.', reward: 4000, goal: 50, value: (c) => cnt(c, 'drifts') },
  { id: 'race_finish', name: 'Off the Grid', desc: 'Finish a Grand Prix race.', reward: 1000, goal: 1, value: (c) => cnt(c, 'races') },
  { id: 'race_podium', name: 'Podium at the PNE', desc: 'Finish a race in the top three.', reward: 2500, goal: 1, value: (c) => cnt(c, 'podiums') },
  { id: 'race_win', name: 'Checkered at Coal Harbour', desc: 'Win a race.', reward: 5000, goal: 1, value: (c) => cnt(c, 'wins') },
  { id: 'race_wins5', name: 'Cup Regular', desc: 'Win 5 races.', reward: 10000, goal: 5, value: (c) => cnt(c, 'wins') },
  { id: 'pc_1', name: 'Wish You Were Here', desc: 'Collect your first postcard.', reward: 500, goal: 1, value: (c) => c.foundCount },
  regionDef('vancouver', 'Vancouver Proper', 'Every postcard in Vancouver.', 10000),
  regionDef('northshore', 'North Shore Local', 'Every postcard in North and West Vancouver.', 8000),
  regionDef('burnaby', 'Burnaby to Port Moody', 'Every postcard in Burnaby, New West and the Tri-Cities.', 6000),
  regionDef('richmond', 'Dyke Road Regular', 'Every postcard in Richmond and Delta.', 6000),
  regionDef('south', 'South of the Fraser', 'Every postcard in Surrey, White Rock and the Valley.', 6000),
  { id: 'pc_all', name: 'Greater Vancouver Collector', desc: 'Collect all the postcards.', reward: 50000, goal: (c) => c.lms.length || 70, value: (c) => c.foundCount },
  { id: 'muni_5', name: 'Metro Hopper', desc: 'Drive through 5 municipalities.', reward: 2000, goal: 5, value: (c) => c.s.munis.length },
  { id: 'muni_12', name: 'Regional District Tour', desc: 'Drive through 12 municipalities.', reward: 8000, goal: 12, value: (c) => c.s.munis.length },
  { id: 'lions_rain', name: 'Lions in the Rain', desc: 'Cross the Lions Gate at night in the rain.', reward: 3000, goal: 1, value: (c) => cnt(c, 'lionsRain') },
  { id: 'seawall', name: 'Round the Rock', desc: 'Lap Stanley Park Drive: Brockton, Prospect Point, Third and Second Beach.', reward: 3000, goal: 1, value: (c) => cnt(c, 'seawall') },
  { id: 'ski_hills', name: 'Three Local Mountains', desc: 'Collect Grouse, Cypress and Seymour.', reward: 5000, goal: 3,
    value: (c) => SKI_HILLS.filter((ids) => ids.some((id) => c.found(id))).length },
  { id: 'ferry_run', name: 'Missed the Boat', desc: 'Drive between the Horseshoe Bay and Tsawwassen terminals.', reward: 6000, goal: 1, value: (c) => cnt(c, 'ferry') },
  { id: 'sunset_bay', name: 'English Bay Sunset', desc: 'Visit the Inukshuk at sunset.', reward: 1500, goal: 1, value: (c) => cnt(c, 'sunset') },
  { id: 'rain_km', name: 'Raincouver', desc: 'Drive 25 km in the rain.', reward: 2500, goal: 25, value: (c) => cnt(c, 'rainKm') },
  { id: 'photo_1', name: 'Say Cheese', desc: 'Save a photo in photo mode.', reward: 500, goal: 1, value: (c) => cnt(c, 'photos') },
];

export function createAchievements(game, store, layer) {
  const ui = () => game.systems.ui;
  const lmSys = () => game.systems.landmarks;
  const queue = [];
  let toastBusy = false;
  let tick = 0;
  let driftT = 0;
  let driftCounted = false;
  const seawallHit = new Array(SEAWALL_LL.length).fill(-1e9);
  let seawallXZ = null;
  let ferryFrom = null;

  const ctx = {
    p: null, s: null, lms: [], foundCount: 0,
    found: (id) => (lmSys()?.isDiscovered ? lmSys().isDiscovered(id) : !!game.profile?.discovered?.has(id)),
  };
  function refreshCtx() {
    ctx.p = game.profile;
    ctx.s = store.data;
    ctx.lms = lmSys()?.list || [];
    ctx.foundCount = ctx.lms.length ? ctx.lms.filter((lm) => ctx.found(lm.id)).length : game.profile?.discovered?.size || 0;
    return ctx;
  }
  const goalOf = (a, c) => (typeof a.goal === 'function' ? a.goal(c) : a.goal);

  function progress(id) {
    const a = ACHIEVEMENTS.find((x) => x.id === id);
    if (!a) return null;
    const c = refreshCtx();
    const goal = goalOf(a, c);
    const value = Math.min(a.value(c), goal);
    return { value, goal, frac: goal > 0 ? value / goal : 0, unlocked: !!store.data.ach[id] };
  }

  function check() {
    const c = refreshCtx();
    if (!c.p) return;
    for (const a of ACHIEVEMENTS) {
      if (store.data.ach[a.id]) continue;
      // postcard goals need the landmark list (the region totals are 0 until it exists)
      if (a.id.startsWith('pc_') && a.id !== 'pc_1' && !c.lms.length) continue;
      if (a.value(c) >= goalOf(a, c)) unlock(a);
    }
  }

  function unlock(a) {
    store.data.ach[a.id] = Date.now();
    store.touch();
    game.profile?.addMoney?.(a.reward, 'achievement');
    game.events.emit('achievement', { id: a.id, name: a.name, reward: a.reward });
    queue.push(a);
  }

  // ---- unlock toast ----------------------------------------------------------------------------
  const tName = h('b', { class: 'ex-ach-name' });
  const tDesc = h('span', { class: 'ex-ach-desc' });
  const tReward = h('span', { class: 'ex-ach-reward' });
  const toastEl = h('div', { class: 'ex-ach' },
    h('div', { class: 'ex-ach-badge' }, h('i')),
    h('div', { class: 'ex-ach-text' }, h('span', { class: 'ex-ach-kicker', text: 'Achievement' }), tName, tDesc),
    tReward);
  layer.appendChild(toastEl);
  const canToast = () => !game.paused && game.mode === 'roam' && !ui()?.current && (game.systems.race?.state ?? 'idle') === 'idle';
  function pumpToast() {
    if (toastBusy || !queue.length || !canToast()) return;
    const a = queue.shift();
    toastBusy = true;
    tName.textContent = a.name;
    tDesc.textContent = a.desc;
    tReward.textContent = '+' + fmtMoney(a.reward);
    toastEl.classList.remove('is-show');
    void toastEl.offsetWidth;
    toastEl.classList.add('is-show');
    ui()?.sound('good');
    setTimeout(() => {
      toastEl.classList.remove('is-show');
      setTimeout(() => (toastBusy = false), 350);
    }, TOAST_MS);
  }

  // ---- event-driven counters ---------------------------------------------------------------------
  const bump = (k, d = 1) => {
    store.data.c[k] = (Number(store.data.c[k]) || 0) + d;
    store.touch();
  };
  const maxc = (k, v) => {
    if (Number.isFinite(v) && v > (Number(store.data.c[k]) || 0)) {
      store.data.c[k] = v;
      store.touch();
    }
  };
  const ev = game.events;
  ev.on('nearMiss', (p) => p && maxc('maxCombo', p.combo));
  ev.on('comboEnded', (p) => p && maxc('bestBank', p.banked));
  ev.on('raceFinish', (p) => {
    if (!p || !Number.isFinite(p.pos)) return;
    const field = Array.isArray(p.results) ? p.results.length : 0;
    bump('races');
    if (field > 1 && p.pos <= 3) bump('podiums');
    if (field > 1 && p.pos === 1) bump('wins');
    check();
  });
  ev.on('photoTaken', () => {
    bump('photos');
    check();
  });
  ev.on('discovery', () => setTimeout(check, 0));
  ev.on('teleport', () => {
    ferryFrom = null;
    seawallHit.fill(-1e9);
  });
  store.onReset(() => {
    queue.length = 0;
    ferryFrom = null;
    seawallHit.fill(-1e9);
  });

  // ---- polled conditions (twice a second while driving) ------------------------------------------
  const near = (id, x, z, r) => {
    const lm = lmSys()?.get?.(id);
    return !!lm && (lm.x - x) ** 2 + (lm.z - z) ** 2 < r * r;
  };
  function poll(dt) {
    const v = game.player?.vehicle;
    const pos = v?.pos || game.player?.car?.root?.position;
    if (!pos) return;
    const x = pos.x;
    const z = pos.z;
    const speed = Math.abs(v?.speed || 0);
    const sky = game.systems.sky;
    const now = game.time.now;
    if (sky?.weather === 'rain' && speed > 1) bump('rainKm', (speed * dt) / 1000);
    if (sky && sky.night > 0.5 && sky.weather === 'rain' && speed > 8 && near('lions_gate_bridge', x, z, LIONS_RADIUS)) maxc('lionsRain', 1);
    if (sky && sky.time >= SUNSET_FROM && sky.time <= SUNSET_TO && near('english_bay_inukshuk', x, z, INUKSHUK_RADIUS)) maxc('sunset', 1);
    if (!seawallXZ) seawallXZ = SEAWALL_LL.map(([lat, lon]) => llToXZ(lon, lat, { x: 0, z: 0 }));
    let oldest = Infinity;
    for (let i = 0; i < seawallXZ.length; i++) {
      const q = seawallXZ[i];
      if ((q.x - x) ** 2 + (q.z - z) ** 2 < SEAWALL_RADIUS * SEAWALL_RADIUS) seawallHit[i] = now;
      oldest = Math.min(oldest, seawallHit[i]);
    }
    if (now - oldest <= SEAWALL_WINDOW_S) maxc('seawall', 1);
    const atHB = near('horseshoe_bay_terminal', x, z, FERRY_RADIUS);
    const atTS = near('tsawwassen_ferry_terminal', x, z, FERRY_RADIUS);
    if (atHB || atTS) {
      const here = atHB ? 'hb' : 'ts';
      if (ferryFrom && ferryFrom !== here) maxc('ferry', 1);
      ferryFrom = here;
    }
    const places = game.places;
    if (places?.loaded) {
      const a = places.areaAt(x, z);
      const city = a && (a.city || a.name);
      if (city && !store.data.munis.includes(city)) {
        store.data.munis.push(city);
        store.touch();
      }
    }
  }

  function update(dt) {
    const driving = !game.paused && (game.mode === 'roam' || game.mode === 'race') && game.player?.control !== 'ai';
    const v = game.player?.vehicle;
    if (driving && v?.drifting) {
      driftT += dt;
      if (!driftCounted && driftT >= DRIFT_COUNT_S) {
        driftCounted = true;
        bump('drifts');
      }
    } else if (driftT > 0) {
      maxc('driftBest', Math.round(driftT * 10) / 10);
      driftT = 0;
      driftCounted = false;
    }
    tick += dt;
    if (tick >= TICK_S) {
      if (driving) poll(tick);
      tick = 0;
      check();
    }
    pumpToast();
  }

  // ---- career screen ---------------------------------------------------------------------------
  let statsEl = null;
  let gridEl = null;
  let kicker = null;

  function statRow(label, value) {
    return h('div', { class: 'ex-st' }, h('span', { text: label }), h('b', { text: value }));
  }
  function buildCareer() {
    const c = refreshCtx();
    const p = c.p || { stats: {}, discovered: new Set(), owned: new Set(), money: 0 };
    const st = p.stats || {};
    clear(statsEl);
    statsEl.append(
      h('div', { class: 'ex-st-name' }, h('span', { text: 'Driver' }), h('b', { text: p.name || 'Driver' })),
      statRow('Cash', fmtMoney(p.money)),
      statRow('Cars owned', fmtInt(p.owned?.size || 0)),
      statRow('Time on the road', fmtHours(st.playTimeS || 0)),
      statRow('Distance', fmtInt(st.distanceKm || 0) + ' km'),
      statRow('Top speed', fmtInt(st.topSpeedKmh || 0) + ' km/h'),
      statRow('Near misses', fmtInt(st.nearMisses || 0)),
      statRow('Best combo', fmtInt(Math.max(st.bestCombo || 0, cnt(c, 'maxCombo')))),
      statRow('Best cut-up', fmtInt(st.bestCutUp || 0) + ' pts'),
      statRow('Drifts', fmtInt(cnt(c, 'drifts'))),
      statRow('Races / wins', fmtInt(cnt(c, 'races')) + ' / ' + fmtInt(Math.max(st.racesWon || 0, cnt(c, 'wins')))),
      statRow('Postcards', `${c.foundCount} / ${c.lms.length || 70}`),
      statRow('Municipalities', fmtInt(c.s.munis.length)),
      statRow('Photos', fmtInt(cnt(c, 'photos'))));
    clear(gridEl);
    let n = 0;
    let earned = 0;
    for (const a of ACHIEVEMENTS) {
      const done = store.data.ach[a.id];
      if (done) {
        n++;
        earned += a.reward;
      }
      const goal = goalOf(a, c);
      const val = Math.min(a.value(c), goal);
      const showBar = !done && goal > 1;
      gridEl.appendChild(h('div', { class: 'ex-at' + (done ? ' is-done' : ''), data: { nav: true, sound: 'none', hint: a.desc } },
        h('div', { class: 'ex-at-badge' }, h('i')),
        h('div', { class: 'ex-at-text' },
          h('b', { text: a.name }),
          h('span', { text: a.desc }),
          showBar && h('div', { class: 'ex-at-bar' }, h('i', { style: { width: Math.round((val / goal) * 100) + '%' } }),
            h('em', { text: (goal >= 10 ? fmtInt(Math.floor(val)) : String(Math.floor(val * 10) / 10)) + ' / ' + fmtInt(goal) }))),
        h('div', { class: 'ex-at-side' },
          h('span', { class: 'ex-at-reward', text: fmtMoney(a.reward) }),
          done && h('span', { class: 'ex-at-date', text: fmtDate(done) }))));
    }
    kicker.textContent = `${n} / ${ACHIEVEMENTS.length} achievements  ·  ${fmtMoney(earned)} earned`;
  }

  const screen = {
    pausesGame: true,
    hidesHud: true,
    create(root) {
      root.classList.add('scr-career');
      const frame = screenFrame({ title: 'Career', kicker: ' ', prompts: [{ key: 'move', label: 'Browse' }, { key: 'tab', label: 'Postcards' }, { key: 'back', label: 'Back' }] });
      kicker = frame.el.querySelector('.ui-kicker');
      statsEl = h('div', { class: 'ex-stats' });
      gridEl = h('div', { class: 'ex-ach-grid' });
      frame.body.append(sectionTabs(game, 'career'), h('div', { class: 'ex-car' }, statsEl, h('div', { class: 'ex-car-scroll ui-scroll' }, gridEl)));
      root.appendChild(frame.el);
    },
    onTab(dir) {
      switchSection(game, 'career', dir);
    },
    onShow(params, info) {
      if (info?.resumed) return;
      check();
      buildCareer();
      const first = gridEl.firstChild;
      if (first) {
        first.dataset.navDefault = '';
        ui()?.setFocus(first);
      }
    },
  };

  return {
    list: ACHIEVEMENTS,
    regions: REGIONS,
    isUnlocked: (id) => !!store.data.ach[id],
    unlockedCount: () => Object.keys(store.data.ach).length,
    progress,
    check,
    update,
    screen,
    pending: () => queue.length,
  };
}
