// Courier jobs (owner: activities), driven by src/activities/activities.js.
// Idle: every job point has a yellow glowing ring. Stop inside one and press interact (act.interact: Q, pad R3)
// -> ui.confirm offer: a destination 2-15 km away (another job point), time
// limit from the nav route length, pay up to 400 + 0.45 $/m. Accepting sets the GPS (game.gps) and shows a
// cyan ring at the destination; the HUD panel counts down and shows the fragile-cargo meter, which drops on
// 'collision' events. Success (drive into the ring) pays by remaining time and cargo; time out / wrecked cargo
// fails; interact during a job asks to cancel; a race, leaving roam or a teleport cancels.
//
//   courier.job            {from, to, len, limit, left, cargo, maxPay} | null
//   courier.ringTargets()  ring objects for the renderer (job points when idle, the destination during a job)
//   courier.offer(job)     open the offer for a job point (tests); courier.start(from, to) skip the offer
//   courier.cancel(reason) courier.update(dt, allowed)   courier.dispose()
import * as THREE from 'three';
import { loadNav, nav } from '../world/nav.js';

const RING_RADIUS = 7; // m (same as the ring mesh)
const RING_DY = 8; // m: the car must be this close to the ring height to deliver
const OFFER_MAX_KMH = 30; // must be this slow to take a job
const MIN_DIST = 2000; // m straight line to the destination
const MAX_DIST = 15000;
const MAX_ROUTE = 19000; // m by road
const ROUTE_FACTOR = 1.35; // straight line -> road length when nav.bin is unavailable
const AVG_SPEED = 13.5; // m/s used for the time limit (~49 km/h through town)
const TIME_SLACK = 40; // s added to the limit
const PAY_BASE = 400;
const PAY_PER_M = 0.45;
const GPS_HANDOFF = 45; // m: clear the GPS here so its own "Arrived" toast never doubles our card
const HIT_MIN_SPEED = 3; // m/s closing speed below which bumps do not hurt the cargo
const HIT_DAMAGE = 2.4; // % per m/s above that
const HIT_MAX = 35; // % per hit
const CARGO = ['a wedding cake', 'fresh sushi', 'a crate of glassware', 'vinyl records', 'two dozen eggs',
  'a stack of pies', 'a fish tank', 'hot pizzas', 'a vintage lamp', 'concert tickets and a cello'];
const YELLOW = new THREE.Color(0.62, 0.44, 0.03); // additive: kept dim so the band never floods the view from inside
const CYAN = new THREE.Color(0.12, 0.5, 0.75);

const round10 = (n) => Math.round(n / 10) * 10;
const fmtClock = (s) => {
  s = Math.max(0, Math.ceil(s));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
};

export function createCourier(game, act) {
  const jobs = act.data.jobs;
  const idleRings = jobs.map((j) => ({ kind: 'ring', x: j.x, z: j.z, name: j.name, color: YELLOW, job: j }));
  const destRings = jobs.map((j) => ({ kind: 'ring', x: j.x, z: j.z, name: j.name, color: CYAN, dest: true, job: j }));
  let offering = false;
  let hitFlag = false;
  let quietRing = null; // job point just finished at: no new offer until the car has left its ring
  loadNav().catch(() => {}); // shared with gps; route lengths fall back to straight lines without it

  const c = {
    job: null,
    get quiet() {
      return quietRing ? quietRing.id : null; // job point whose ring is muted until the car leaves it (tests)
    },

    ringTargets() {
      if (c.job) return [destRings[jobs.indexOf(c.job.to)]];
      return idleRings;
    },

    /** Job point the car is standing in, or null. */
    at(p) {
      for (const j of jobs) {
        const dx = p.x - j.x, dz = p.z - j.z;
        if (dx * dx + dz * dz < RING_RADIUS * RING_RADIUS) return j;
      }
      return null;
    },

    pickDestination(from) {
      const cands = [];
      let nearest = null, nd = Infinity;
      for (const j of jobs) {
        if (j === from) continue;
        const d = Math.hypot(j.x - from.x, j.z - from.z);
        if (d >= MIN_DIST && d <= MAX_DIST) cands.push(j);
        if (d >= MIN_DIST && d < nd) {
          nd = d;
          nearest = j;
        }
      }
      for (let tries = 0; tries < 5 && cands.length; tries++) {
        const to = cands.splice(Math.floor(Math.random() * cands.length), 1)[0];
        const len = routeLength(from, to);
        if (len <= MAX_ROUTE) return { to, len };
      }
      return nearest ? { to: nearest, len: routeLength(from, nearest) } : null;
    },

    async offer(from) {
      if (offering || c.job) return;
      const pick = c.pickDestination(from);
      if (!pick) return;
      const { to, len } = pick;
      const limit = Math.round((len / AVG_SPEED + TIME_SLACK) / 5) * 5;
      const maxPay = round10(PAY_BASE + len * PAY_PER_M);
      const cargo = CARGO[Math.floor(Math.random() * CARGO.length)];
      const ui = game.systems.ui;
      let yes = true;
      if (ui?.confirm) {
        offering = true;
        ui.sound?.('open');
        yes = await ui.confirm(
          `Take ${cargo} to ${to.name}. ${(len / 1000).toFixed(1)} km, ${fmtClock(limit)} on the clock, up to $${maxPay.toLocaleString('en-US')}. Fragile: drive smooth.`,
          { title: 'Courier job', yes: 'Take the job', no: 'Not now', defaultYes: true });
        offering = false;
      }
      if (!yes || c.job || !act.allowed()) return;
      c.start(from, to, { len, limit, maxPay, cargoName: cargo });
    },

    start(from, to, o = {}) {
      const len = o.len ?? routeLength(from, to);
      const limit = o.limit ?? Math.round((len / AVG_SPEED + TIME_SLACK) / 5) * 5;
      c.job = { from, to, len, limit, left: limit, cargo: 100, maxPay: o.maxPay ?? round10(PAY_BASE + len * PAY_PER_M), cargoName: o.cargoName || 'a parcel' };
      game.gps?.setDestination?.(to.x, to.z, { name: to.name });
      act._refreshRings();
      act.cards.show({ kind: 'good', kicker: 'COURIER JOB', big: (len / 1000).toFixed(1), unit: 'KM', sub: 'Deliver to ' + to.name, note: fmtClock(limit) });
      game.systems.ui?.sound?.('select');
      game.events.emit('activity', { type: 'courier', state: 'start', from: from.id, to: to.id, len, limit, maxPay: c.job.maxPay });
    },

    end(state, card) {
      const j = c.job;
      if (!j) return;
      c.job = null;
      quietRing = j.to;
      const gps = game.gps;
      if (gps?.active && gps.destination?.name === j.to.name) gps.clear();
      act._refreshRings();
      act.cards.job(null);
      if (card) act.cards.show(card, state === 'success' ? 5000 : 4200);
      return j;
    },

    cancel(reason = 'player') {
      const j = c.end('cancel', { kind: 'bad', kicker: 'COURIER', big: 'CANCELLED',
        sub: reason === 'race' ? 'A race started' : reason === 'teleport' ? 'You left the route' : 'Job dropped' });
      if (!j) return;
      game.systems.ui?.sound?.('back');
      game.events.emit('activity', { type: 'courier', state: 'cancel', reason, to: j.to.id });
    },

    fail(reason) {
      const j = c.end('fail', { kind: 'bad', kicker: 'DELIVERY FAILED', big: 'FAILED',
        sub: reason === 'time' ? 'Out of time' : 'The cargo did not survive' });
      if (!j) return;
      game.systems.ui?.sound?.('error');
      game.events.emit('activity', { type: 'courier', state: 'fail', reason, to: j.to.id });
    },

    succeed() {
      const j = c.job;
      const tf = Math.max(0, j.left / j.limit);
      const pay = Math.max(100, round10(j.maxPay * (0.55 + 0.45 * tf) * (0.25 + 0.75 * j.cargo / 100)));
      c.end('success', { kind: 'good', kicker: 'DELIVERED', big: String(Math.round(j.cargo)), unit: '% CARGO', sub: j.to.name,
        money: pay, note: fmtClock(j.left) + ' LEFT' });
      game.profile?.addMoney(pay, 'courier');
      act._setStat('jobs', act._stat('jobs') + 1);
      act._setStat('jobCash', act._stat('jobCash') + pay);
      game.systems.audio?.playAny?.(['ui_good', 'ui_notify'], { bus: 'ui' });
      game.systems.fx?.emit?.('confetti', j.to.x, (game.player?.vehicle?.pos.y ?? 0) + 2, j.to.z, { count: 40, spread: 5, vy: 5 });
      game.events.emit('activity', { type: 'courier', state: 'success', to: j.to.id, pay, cargo: j.cargo, left: j.left });
    },

    update(dt, allowed) {
      const pressed = act.interact;
      const keyText = act.keyText;
      const v = game.player?.vehicle;

      if (c.job) {
        const rs = game.systems.race?.state;
        if ((rs && rs !== 'idle') || (game.mode !== 'roam' && game.mode !== 'photo')) {
          c.cancel('race');
          return;
        }
        if (!game.paused) c.job.left -= dt;
        act.cards.job({ dest: c.job.to.name, timeS: c.job.left, cargo: c.job.cargo, hit: hitFlag });
        hitFlag = false;
        if (!allowed || !v) return;
        const d = Math.hypot(v.pos.x - c.job.to.x, v.pos.z - c.job.to.z);
        const gps = game.gps;
        if (d < GPS_HANDOFF && gps?.active && gps.destination?.name === c.job.to.name) gps.clear();
        const ring = destRings[jobs.indexOf(c.job.to)];
        const level = !ring.placed || Math.abs(v.pos.y - ring.py) < RING_DY; // not from a bridge above the ring
        if (d < RING_RADIUS + 1 && level) c.succeed();
        else if (c.job.left <= 0) c.fail('time');
        else if (pressed && !offering) {
          offering = true;
          const ui = game.systems.ui;
          Promise.resolve(ui?.confirm ? ui.confirm('Drop this delivery? You will not be paid.', { title: 'Cancel job', yes: 'Drop it', no: 'Keep going' }) : true)
            .then((yes) => {
              offering = false;
              if (yes && c.job) c.cancel('player');
            });
        }
        return;
      }

      act.cards.job(null);
      const inside = v ? c.at(v.pos) : null; // judged without `allowed`: a frozen frame must not end the quiet time
      if (inside !== quietRing) quietRing = null;
      const here = allowed ? inside : null;
      if (!here || offering || here === quietRing || act.tour?.active) return;
      const slow = Math.abs(v.speed) * 3.6 < OFFER_MAX_KMH;
      act.setPrompt(slow ? 'Courier job: ' + here.name : 'Slow down for a job', keyText);
      if (pressed && slow) c.offer(here);
    },

    dispose() {
      game.events.off('collision', onCollision);
      game.events.off('teleport', onTeleport);
    },
  };

  function routeLength(from, to) {
    const straight = Math.hypot(to.x - from.x, to.z - from.z);
    if (!nav.ready) return straight * ROUTE_FACTOR;
    const r = nav.route({ x: from.x, z: from.z }, { x: to.x, z: to.z });
    return r && r.length > straight * 0.9 ? r.length : straight * ROUTE_FACTOR;
  }
  function onCollision(p) {
    if (!c.job || !p || !act.allowed()) return;
    const dmg = Math.min(HIT_MAX, Math.max(0, ((p.speed ?? 0) - HIT_MIN_SPEED) * HIT_DAMAGE));
    if (dmg < 1) return;
    c.job.cargo = Math.max(0, c.job.cargo - dmg);
    hitFlag = true;
    if (c.job.cargo <= 0) c.fail('cargo');
  }
  function onTeleport() {
    if (c.job) c.cancel('teleport');
  }
  game.events.on('collision', onCollision);
  game.events.on('teleport', onTeleport);
  return c;
}
