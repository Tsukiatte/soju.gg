// City tours (owner: activities), driven by src/activities/activities.js.
// Three guided drives from data/activities.json `tours` (Downtown Loop, North Shore, Richmond and the Delta),
// each a chain of 6-8 landmarks. Idle: a green ring at the first stop of every tour; stop in it and press
// interact -> ui.confirm -> the tour starts: the first landmark's blurb is shown, the GPS (game.gps) leads to
// the next stop; arriving within ARRIVE_M of a stop shows its name + blurb and routes on. $300 per stop,
// $3,000 for the last one (first completion only; replays pay the stops). Interact during a tour asks to stop
// it; a race, leaving roam, a courier job or a teleport ends it. No "drive for me": the player's AI driver
// (player.setControl('ai')) follows roads but cannot drive to a destination, so the toggle is left out.
//
//   tour.active  {tour, i (next stop index), started}  | null
//   tour.ringTargets()   tour.start(tour)   tour.stop(reason)   tour.update(dt, allowed)
import * as THREE from 'three';

const RING_RADIUS = 7; // m (same ring mesh as the courier)
const START_MAX_KMH = 30;
const ARRIVE_M = 45; // m from the road point of a stop
const STOP_REWARD = 300;
const FINISH_REWARD = 3000;
const GREEN = new THREE.Color(0.2, 0.62, 0.22);

export function createTour(game, act) {
  const tours = act.data.tours || [];
  const rings = tours.map((t) => ({ kind: 'ring', x: t.x, z: t.z, name: t.name, color: GREEN, tour: t }));
  let asking = false;
  let quiet = null;

  const T = {
    active: null,

    ringTargets() {
      return T.active || act.courier?.job ? [] : rings;
    },

    at(p) {
      for (const t of tours) {
        const dx = p.x - t.x, dz = p.z - t.z;
        if (dx * dx + dz * dz < RING_RADIUS * RING_RADIUS) return t;
      }
      return null;
    },

    async offer(t) {
      if (asking || T.active) return;
      const ui = game.systems.ui;
      let yes = true;
      if (ui?.confirm) {
        asking = true;
        ui.sound?.('open');
        yes = await ui.confirm(`${t.stops.length} sights, about ${Math.round(t.straightM / 1000 * 1.3)} km. Follow the GPS line and take in the view.`,
          { title: t.name, yes: 'Start the tour', no: 'Not now', defaultYes: true });
        asking = false;
      }
      if (yes && !T.active && act.allowed() && !act.courier?.job) T.start(t);
    },

    start(t) {
      T.active = { tour: t, i: 1, started: game.time.now };
      act._refreshRings();
      showStop(t, 0, 0);
      routeTo(t.stops[1]);
      game.systems.ui?.sound?.('select');
      game.events.emit('activity', { type: 'tour', state: 'start', id: t.id, first: t.stops[0].id });
    },

    stop(reason = 'player') {
      const a = T.active;
      if (!a) return;
      T.active = null;
      quiet = a.tour;
      clearGps(a);
      act._refreshRings();
      if (reason !== 'done') {
        act.cards.show({ kind: 'bad', kicker: a.tour.name.toUpperCase(), big: 'TOUR ENDED', sub: `${a.i - 1} of ${a.tour.stops.length} sights seen` });
        game.systems.ui?.sound?.('back');
        game.events.emit('activity', { type: 'tour', state: 'stop', id: a.tour.id, reason, seen: a.i - 1 });
      }
    },

    update(dt, allowed) {
      const v = game.player?.vehicle;
      const a = T.active;
      if (a) {
        const rs = game.systems.race?.state;
        if ((rs && rs !== 'idle') || (game.mode !== 'roam' && game.mode !== 'photo') || act.courier?.job) {
          T.stop('race');
          return;
        }
        if (!allowed || !v) return;
        const s = a.tour.stops[a.i];
        if (Math.hypot(v.pos.x - s.x, v.pos.z - s.z) < ARRIVE_M) arrive(a);
        else if (act.interact && !asking) {
          asking = true;
          const ui = game.systems.ui;
          Promise.resolve(ui?.confirm ? ui.confirm('Stop the tour here?', { title: a.tour.name, yes: 'Stop', no: 'Keep going' }) : true)
            .then((yes) => {
              asking = false;
              if (yes && T.active) T.stop('player');
            });
        }
        return;
      }
      const inside = v ? T.at(v.pos) : null;
      if (inside !== quiet) quiet = null;
      const here = allowed && !act.courier?.job ? inside : null;
      if (!here || asking || here === quiet) return;
      const slow = Math.abs(v.speed) * 3.6 < START_MAX_KMH;
      act.setPrompt(slow ? 'City tour: ' + here.name : 'Slow down for the tour', act.keyText);
      if (act.interact && slow) T.offer(here);
    },

    dispose() {
      game.events.off('teleport', onTeleport);
    },
  };

  function showStop(t, i, reward) {
    const s = t.stops[i];
    act.cards.show({ kind: 'tour', kicker: `${t.name.toUpperCase()}  ${i + 1} / ${t.stops.length}`, big: s.name, sub: s.blurb,
      money: reward, note: i + 1 < t.stops.length ? 'NEXT: ' + t.stops[i + 1].name.toUpperCase() : '' }, 7500);
  }
  function routeTo(s) {
    game.gps?.setDestination?.(s.x, s.z, { name: s.name });
  }
  function clearGps(a) {
    const gps = game.gps;
    const s = a.tour.stops[Math.min(a.i, a.tour.stops.length - 1)];
    if (gps?.active && gps.destination?.name === s.name) gps.clear();
  }
  function arrive(a) {
    const t = a.tour;
    const i = a.i;
    const last = i === t.stops.length - 1;
    const bit = tours.indexOf(t);
    const firstFinish = last && !((act._stat('tours') >>> bit) & 1);
    const reward = STOP_REWARD + (firstFinish ? FINISH_REWARD : 0);
    clearGps(a);
    game.profile?.addMoney(reward, 'tour');
    game.systems.audio?.playAny?.(['ui_good', 'ui_notify'], { bus: 'ui' });
    game.events.emit('activity', { type: 'tour', state: last ? 'finish' : 'stop', id: t.id, stop: t.stops[i].id, i, reward });
    if (last) {
      if (firstFinish) act._setStat('tours', (act._stat('tours') | (1 << bit)) >>> 0);
      T.active = null;
      quiet = null;
      act._refreshRings();
      act.cards.show({ kind: 'good', kicker: 'TOUR COMPLETE', big: t.stops[i].name, sub: t.stops[i].blurb, money: reward,
        note: t.name.toUpperCase() }, 8000);
      game.systems.fx?.emit?.('confetti', game.player.vehicle.pos.x, game.player.vehicle.pos.y + 2, game.player.vehicle.pos.z, { count: 50, spread: 6, vy: 6 });
      return;
    }
    a.i++;
    showStop(t, i, reward);
    routeTo(t.stops[a.i]);
  }
  function onTeleport() {
    if (T.active) T.stop('teleport');
  }
  game.events.on('teleport', onTeleport);
  return T;
}
