// System 'garage': car showroom, shop, colour selection, test drives and quick spawn.
//
// Owns the 3D showroom (showroom.js), the thumbnail renderer (thumbnails.js), the quick-spawn strip
// (quickSpawn.js) and registers the UI screen 'garage' (src/ui/screens/garage.js). Works against the
// contracts of ARCHITECTURE 3.4 / 6.3 with optional chaining: without a player system the choice is
// only stored in the profile, without a profile a local one is used, and without the real car roster
// the stand-ins of standins.js are shown (?garageStandin=1 forces them).
//
// Public API (docs/contracts/garage.md):
//   garage.cars, garage.getCar(id)             the roster in use
//   garage.open({carId, color}?) -> bool       open the showroom screen (always allowed)
//   garage.request() -> bool                   like the 'garage' key: showroom if nearly stopped, else toast
//   garage.thumbnail(carId, colorHex?) -> Promise<string>   PNG data URL, cached (192x108, transparent)
//   garage.thumbnailNow(carId, colorHex?) -> string | null  cached URL only
//   garage.spawn(carId, colorHex?, {keepSpeed, effect, finish}) -> bool   swap the player car in place
//   garage.quickSpawn.open() / close() / isOpen
//   garage.testDrive(carId, colorHex?, finish?) -> bool, garage.endTestDrive(), garage.testDriving
//   garage.recent : carId[]                    last 5 cars driven (newest first)
//   garage.currentCar() -> {carId, color}
//
// The 'garage' key (G / Tab / d-pad down) belongs to the UI system, which opens the screen 'garage' on
// key-down. beginSession() decides what that means: showroom when the car is (nearly) stopped or the
// game is paused / in the menu; on the move the screen steps back out at once, a tap shows "stop first"
// and holding the key for 0.4 s opens quick spawn (the d-pad opens it directly). R3 = quick spawn.
// URL: ?garage=1 opens the showroom after boot (tests), ?garageStandin=1 uses the stand-in cars.
import { storage } from '../core/settings.js';
import { createStudio } from './studio.js';
import { createShowroom } from './showroom.js';
import { createThumbnails } from './thumbnails.js';
import { createQuickSpawn } from './quickSpawn.js';
import {
  purchaseState, buy as buyRule, defaultColor, likeSample, sameColor, pushRecent, carriedSpeed, RECENT_MAX, fmtMoney, toInt,
} from './catalog.js';

const STOP_KMH = 8; // "nearly stopped": the garage key opens the showroom below this speed
const HOLD_SECONDS = 0.4; // holding the garage key this long on the move opens quick spawn
const TEST_DRIVE_SECONDS = 60;
const START_MONEY = 25000; // only for the local fallback profile
const PAD_QUICK_BUTTON = 11; // R3
const MOVED_TOLERANCE = 0.75; // metres: setCar implementations that respawn elsewhere are put back

/** In-memory profile with the contract's surface, used only when the profile system is absent. */
function localProfile(getCar, events) {
  const p = {
    money: START_MONEY, owned: new Set(), currentCar: null, currentColor: null,
    buyCar(id) {
      if (p.owned.has(id)) return true;
      const spec = getCar(id);
      if (!spec || spec.price > p.money) return false;
      p.money -= spec.price;
      p.owned.add(id);
      events.emit('moneyChanged', { money: p.money, delta: -spec.price, reason: 'car' });
      events.emit('carPurchased', { carId: id });
      return true;
    },
    canUse: () => true,
    save() {},
  };
  return p;
}

export function create(game) {
  const { events, settings } = game;
  const studio = createStudio(game);
  const offs = [];
  let roster = { CARS: [], getCar: () => undefined, buildCar: null, standin: false };
  let showroom = null;
  let thumbs = null;
  let quick = null;
  let ui = null;
  let layer = null; // DOM layer for the quick-spawn strip and the test-drive chip
  let chip = null;
  let fallbackProfile = null;
  let session = null; // {prevMode, pendingMode, origin:{carId,color}, viewOnly, moving}
  let testDrive = null; // {t, carId, color, origin, pose}
  let hold = null; // {t, frames}: the garage key was refused on the move; tap = toast, hold = quick spawn
  let padQuickPrev = false;
  let lastChip = -1;
  const recent = (storage.get('garage.recent', []) || []).filter((s) => typeof s === 'string').slice(0, RECENT_MAX);
  const paints = storage.get('garage.paint', {}) || {}; // carId -> {hex, finish}: custom finishes
  const colors = storage.get('garage.colors', {}) || {}; // carId -> colour last chosen in the garage

  const profile = () => game.profile || fallbackProfile;
  const freeSpawn = () => settings.get('freeSpawn') !== false;
  const sound = (id) => events.emit('uiSound', { id });
  const toast = (text, kind = 'info', ms) => events.emit('toast', { text, kind, ms });
  const speedKmh = () => Math.abs(game.player?.vehicle?.speed || 0) * 3.6;
  const usable = (spec) => purchaseState(spec, profile(), freeSpawn()).canSelect;

  function currentCar() {
    const p = profile();
    const carId = game.player?.carId ?? p?.currentCar ?? roster.CARS[0]?.id ?? null;
    const spec = roster.getCar(carId) || roster.CARS[0];
    if (!spec) return { carId: null, color: null };
    const color = (game.player?.carId === spec.id ? game.player.color : null) ?? (p?.currentCar === spec.id ? p.currentColor : null) ?? defaultColor(spec);
    return { carId: spec.id, color };
  }

  function pose() {
    const v = game.player?.vehicle;
    if (!v || !v.pos) return null;
    return { x: v.pos.x, y: v.pos.y, z: v.pos.z, yaw: v.yaw || 0 };
  }

  /** Colour to bring a car back in: the one it has now, else the one last picked in the garage. */
  function colorFor(carId) {
    const spec = roster.getCar(carId);
    if (!spec) return null;
    const cur = currentCar();
    if (cur.carId === carId && cur.color != null) return cur.color;
    const c = colors[carId];
    return typeof c === 'number' ? likeSample(c, defaultColor(spec)) : defaultColor(spec);
  }

  /** Paint finish for a car + colour: a remembered custom one, else undefined (the factory decides). */
  function finishFor(carId, color) {
    const p = paints[carId];
    return p && color != null && sameColor(p.hex, color) ? p.finish : undefined;
  }
  function rememberPaint(carId, color, finish) {
    if (finish) paints[carId] = { hex: toInt(color), finish };
    else delete paints[carId];
    storage.set('garage.paint', paints);
  }
  function applyFinish(carId, color) {
    const finish = finishFor(carId, color);
    const car = game.player?.car;
    if (finish && car && typeof car.setColor === 'function' && game.player.carId === carId) {
      try {
        car.setColor(color, finish);
      } catch (err) {
        console.warn('[garage] could not apply the paint finish', err);
      }
    }
  }

  /**
   * Swap the player car. Stays in place and keeps the heading (opts.pose puts it somewhere else);
   * with keepSpeed the new car keeps the direction of travel and as much speed as it can carry.
   */
  function swapPlayerCar(carId, color, opts = {}) {
    const spec = roster.getCar(carId);
    if (!spec) return false;
    const hex = likeSample(color ?? defaultColor(spec), defaultColor(spec));
    if (opts.finish !== undefined) rememberPaint(carId, hex, opts.finish);
    colors[carId] = toInt(hex);
    storage.set('garage.colors', colors);
    const p = game.player;
    if (!p || typeof p.setCar !== 'function') {
      // no player system (isolated tests): remember the choice for the next session
      const prof = profile();
      if (prof) {
        prof.currentCar = carId;
        prof.currentColor = hex;
        prof.save?.();
      }
      events.emit('carChanged', { carId, color: hex });
    } else {
      const v0 = p.vehicle;
      const before = v0 && v0.pos ? { x: v0.pos.x, y: v0.pos.y, z: v0.pos.z, yaw: v0.yaw || 0, speed: v0.speed || 0 } : null;
      const state = opts.keepSpeed && v0 && typeof v0.getState === 'function' ? v0.getState() : null;
      p.setCar(carId, hex);
      const v1 = p.vehicle;
      const at = opts.pose || before;
      if (v1 && v1.pos && at) {
        const moved = Math.hypot(v1.pos.x - at.x, v1.pos.z - at.z) > MOVED_TOLERANCE || Math.abs(v1.pos.y - at.y) > 2;
        if (moved) {
          if (typeof v1.teleport === 'function') v1.teleport(at.x, at.y + 0.05, at.z, at.yaw);
          else p.teleport?.(at.x, at.z, at.yaw);
        }
        if (state && before && Math.abs(before.speed) > 0.5 && typeof v1.setState === 'function') {
          const k = carriedSpeed(before.speed, spec) / before.speed;
          const s1 = v1.getState();
          s1.vel.copy(state.vel).multiplyScalar(k);
          s1.gear = Math.max(1, Math.min(state.gear || 1, (spec.gears && spec.gears.length) || 1));
          v1.setState(s1);
        }
      }
      applyFinish(carId, hex);
    }
    if (opts.remember !== false) {
      pushRecent(recent, carId);
      storage.set('garage.recent', recent);
    }
    if (opts.effect) spawnEffect();
    return true;
  }

  function spawnEffect() {
    const fx = game.systems.fx;
    const v = game.player?.vehicle;
    if (!fx || !v || !v.pos) return;
    const { x, y, z } = v.pos;
    try {
      fx.shockwave?.(x, y + 0.15, z, 7, 0xffc400, 0.45);
      fx.emit?.('star', x, y + 0.9, z, { count: 16, spread: 4.5, vy: 3, size: 0.4, life: 0.7, color: 0xffe680 });
      fx.emit?.('glow', x, y + 0.8, z, { count: 1, size: 6, life: 0.3, color: 0xffffff });
      fx.flash?.(0xffffff, 0.22, 0.16);
    } catch (err) {
      console.warn('[garage] spawn effect failed', err);
    }
  }

  // ---- showroom session (driven by the UI screen) ------------------------------------------------------
  /**
   * Called by the screen when it is shown. false = the showroom is not available right now (the screen
   * closes itself again): the player is driving, so the key means quick spawn or a hint.
   */
  function beginSession(params = {}) {
    let granted = !!params.granted;
    let startId = params.carId;
    let startColor = params.color;
    if (testDrive) {
      // the garage key during a test drive: back to the showroom with the car that was tried
      const td = testDrive;
      endTestDrive({ reopen: false });
      startId = startId ?? td.carId;
      startColor = startColor ?? td.color;
      granted = true;
    }
    const live = !game.paused && !granted;
    if (live && game.mode === 'race') {
      toast('The garage is closed during a race');
      return false;
    }
    if (live && game.mode === 'roam') {
      if (quick.isOpen) {
        quick.close();
        return false;
      }
      if (speedKmh() > STOP_KMH) {
        if (ui?.usingPad) quick.open({ pad: true });
        else hold = { t: 0, frames: 0 };
        return false;
      }
    }
    quick.close();
    hold = null;
    const cur = currentCar();
    session = {
      prevMode: session ? session.prevMode : game.mode === 'garage' ? 'roam' : game.mode,
      pendingMode: null,
      origin: cur,
      viewOnly: game.mode === 'race',
      moving: speedKmh() > STOP_KMH,
    };
    showroom.enter();
    const spec = roster.getCar(startId) || roster.getCar(cur.carId);
    if (spec) {
      const color = startColor ?? (spec.id === cur.carId ? cur.color : colorFor(spec.id));
      showroom.show(spec, color, { instant: true, finish: finishFor(spec.id, color) });
    }
    // the mode switch is deferred: the UI is in the middle of opening the screen
    queueMicrotask(() => {
      if (session && game.mode !== 'garage') game.setMode('garage');
    });
    return true;
  }

  function endSession() {
    if (!session) return;
    const s = session;
    session = null;
    showroom.leave();
    queueMicrotask(() => {
      if (!session && game.mode === 'garage') game.setMode(s.pendingMode || s.prevMode || 'roam');
    });
  }

  function startTestDrive(carId, color, finish) {
    const spec = roster.getCar(carId);
    if (!spec || !session) return false;
    if (session.viewOnly || typeof game.player?.setCar !== 'function') {
      toast(session.viewOnly ? 'Finish the race first' : 'Test drives need a car on the road', 'bad');
      sound('error');
      return false;
    }
    const origin = session.origin;
    session.pendingMode = 'roam'; // from the main menu a test drive goes straight to the road
    ui?.closeAll(); // ends the session through the screen's onHide
    testDrive = { t: TEST_DRIVE_SECONDS, carId, color, origin, pose: pose() };
    swapPlayerCar(carId, color, { keepSpeed: false, remember: false, effect: true, finish });
    lastChip = -1;
    toast(`Test drive: ${spec.name}. ${TEST_DRIVE_SECONDS} seconds on the clock.`, 'info', 3200);
    return true;
  }

  /** Back into the car the player came in. opts.reopen (default true) returns to the showroom. */
  function endTestDrive(opts = {}) {
    const td = testDrive;
    if (!td) return;
    testDrive = null;
    if (chip) {
      chip.classList.remove('is-on');
      chip.style.display = 'none';
    }
    if (td.origin.carId) swapPlayerCar(td.origin.carId, td.origin.color, { pose: opts.inPlace ? null : td.pose, keepSpeed: false, remember: false });
    if (opts.reopen !== false && (game.mode === 'roam' || game.mode === 'garage')) garage.open({ carId: td.carId, color: td.color });
  }

  function updateChip() {
    if (!chip || !testDrive) return;
    const s = Math.max(0, Math.ceil(testDrive.t));
    if (s === lastChip) return;
    lastChip = s;
    chip.style.display = '';
    chip.classList.add('is-on');
    chip.classList.toggle('is-last', s <= 10);
    chip.querySelector('.gar-chip-time').textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }

  const uiBusy = () => !!ui && (!!ui.current || !!ui.root.querySelector('.ui-modal'));
  const stopFirst = () => toast(ui?.usingPad ? 'Stop the car to enter the garage' : 'Stop the car to enter the garage, or hold G for quick spawn');

  const garage = {
    name: 'garage',
    get cars() {
      return roster.CARS;
    },
    getCar: (id) => roster.getCar(id),
    get standin() {
      return roster.standin;
    },
    get showroom() {
      return showroom;
    },
    get session() {
      return session;
    },
    get testDriving() {
      return !!testDrive;
    },
    recent,
    profile,
    freeSpawn,
    currentCar,
    colorFor,
    finishFor,
    beginSession,
    endSession,

    async init() {
      const forceStandin = game.params.get('garageStandin') === '1';
      let carsMod = null;
      let factoryMod = null;
      if (!forceStandin) {
        try {
          carsMod = await import('../vehicle/cars/index.js');
          factoryMod = await import('../vehicle/carFactory.js');
        } catch (err) {
          console.warn(`[garage] car roster / factory unavailable (${err && err.message}); using stand-ins`);
        }
      }
      if (carsMod?.CARS?.length && typeof factoryMod?.buildCar === 'function') {
        roster = { CARS: carsMod.CARS, getCar: carsMod.getCar, buildCar: factoryMod.buildCar, standin: false };
      } else {
        const st = await import('./standins.js');
        roster = { CARS: st.CARS, getCar: st.getCar, buildCar: st.buildCar, standin: true };
      }
      if (!game.profile) {
        fallbackProfile = localProfile(roster.getCar, events);
        if (roster.CARS[0]) fallbackProfile.owned.add(roster.CARS[0].id);
      }
      const deps = { buildCar: (spec, hex, o) => roster.buildCar(spec, hex, o), getCar: roster.getCar };
      showroom = createShowroom(game, { ...deps, studio });
      thumbs = createThumbnails(game, { ...deps, studio: createStudio(game) });
      quick = createQuickSpawn(game, garage);

      ui = game.systems.ui && game.params.get('ui') !== '0' ? game.systems.ui : null;
      if (ui) {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = new URL('./garage.css', import.meta.url).href;
        document.head.appendChild(link);
        layer = document.createElement('div');
        layer.className = 'gar-layer';
        chip = document.createElement('div');
        chip.className = 'gar-chip';
        chip.innerHTML = '<span class="gar-chip-label">Test drive</span><span class="gar-chip-time">1:00</span>'
          + '<span class="gar-chip-hint"><kbd class="ui-key">G</kbd><b>Back to the garage</b></span>';
        chip.style.display = 'none'; // shown only during a test drive (and never as bare text if the css is missing)
        layer.appendChild(chip);
        // HUD level: above the HUD, below the dim layer and the screens
        ui.root.insertBefore(layer, ui.root.querySelector('.ui-dim'));
        quick.mount(layer);
        try {
          const mod = await import('../ui/screens/garage.js');
          ui.registerScreen('garage', mod.default(game, ui, garage));
        } catch (err) {
          console.error('[garage] could not register the garage screen', err);
        }
      }

      // a car left over from an interrupted test drive, or one that is no longer usable (free spawn
      // switched off): fall back to the newest usable car
      const cur = roster.getCar(game.player?.carId);
      if (cur && !usable(cur)) {
        const prof = profile();
        const pick = recent.map(roster.getCar).find((s) => s && usable(s))
          || roster.CARS.find((s) => prof?.owned?.has(s.id)) || roster.CARS[0];
        if (pick && pick.id !== cur.id) swapPlayerCar(pick.id, colorFor(pick.id), { remember: false });
      } else if (cur) applyFinish(cur.id, game.player.color);

      offs.push(
        events.on('carChanged', (p) => {
          if (!p || typeof p.carId !== 'string') return;
          if (!testDrive && roster.getCar(p.carId) && recent[0] !== p.carId) {
            pushRecent(recent, p.carId);
            storage.set('garage.recent', recent);
          }
        }),
        events.on('modeChanged', ({ mode }) => {
          if (testDrive && mode !== 'roam' && mode !== 'garage') endTestDrive({ reopen: false, inPlace: true });
          if (mode !== 'roam') {
            quick?.close();
            hold = null;
          }
        }),
        events.on('uiScreen', ({ current }) => {
          if (current) quick?.close();
          if (chip) chip.style.visibility = current ? 'hidden' : '';
        }),
        events.on('booted', () => {
          if (game.params.get('garage') === '1') garage.open();
        }),
      );
    },

    /** Open the showroom screen; params {carId, color} pick the car on the turntable. */
    open(params = {}) {
      if (!ui) return false;
      return ui.open('garage', { ...params, granted: true });
    },

    /** Same as pressing the 'garage' key: the showroom when (nearly) stopped, otherwise a hint. */
    request() {
      return ui ? ui.open('garage') : false;
    },

    thumbnail(carId, colorHex) {
      return thumbs ? thumbs.get(carId, colorHex) : Promise.resolve('');
    },
    thumbnailNow(carId, colorHex) {
      return thumbs ? thumbs.peek(carId, colorHex) : null;
    },

    /** Swap the player car in place (quick spawn, other systems). Refuses cars the profile cannot use. */
    spawn(carId, colorHex, opts = {}) {
      const spec = roster.getCar(carId);
      if (!spec) return false;
      if (!usable(spec)) {
        toast(`${spec.name} is not in your garage yet (${fmtMoney(spec.price)})`, 'bad');
        sound('error');
        return false;
      }
      if (testDrive) endTestDrive({ reopen: false, inPlace: true });
      const color = colorHex ?? colorFor(carId);
      return swapPlayerCar(carId, color, {
        keepSpeed: opts.keepSpeed !== false, effect: opts.effect !== false, finish: opts.finish !== undefined ? opts.finish : finishFor(carId, color) ?? null,
      });
    },

    // ---- shop actions used by the screen --------------------------------------------------------------
    /** SELECT: leave the garage in this car. finish: custom paint finish, or undefined for the factory's. */
    select(carId, color, finish) {
      const spec = roster.getCar(carId);
      if (!spec || !session) return false;
      if (session.viewOnly) {
        toast('Finish the race before changing cars');
        sound('error');
        return false;
      }
      if (!usable(spec)) {
        sound('error');
        return false;
      }
      const s = session;
      const changed = carId !== s.origin.carId || !sameColor(color, s.origin.color) || (finish ?? null) !== (finishFor(carId, color) ?? null);
      ui?.closeAll(); // ends the session through the screen's onHide
      if (changed) swapPlayerCar(carId, color, { keepSpeed: s.moving, finish: finish ?? null });
      toast(changed ? `${spec.name} is ready` : 'Back on the road', 'good', 1800);
      return true;
    },

    /** BUY after a confirmation. Resolves {ok, reason}. */
    async buy(carId) {
      const spec = roster.getCar(carId);
      const prof = profile();
      if (!spec || !prof) return { ok: false, reason: 'unavailable' };
      const st = purchaseState(spec, prof, freeSpawn());
      if (!st.canBuy) {
        sound('error');
        return { ok: false, reason: st.owned ? 'owned' : 'funds' };
      }
      const yes = ui
        ? await ui.confirm(`Buy the ${spec.name} for ${fmtMoney(spec.price)}? You will have ${fmtMoney(prof.money - spec.price)} left.`, { title: 'Purchase', yes: 'Buy', no: 'Cancel' })
        : true;
      if (!yes) return { ok: false, reason: 'cancelled' };
      const res = buyRule(spec, prof);
      if (res.ok) {
        sound('buy');
        toast(`${spec.name} delivered to your garage`, 'money', 2600);
      } else sound('error');
      return res;
    },

    testDrive: startTestDrive,
    endTestDrive,

    update(dt) {
      if (!showroom) return;
      if (hold) {
        // the garage key was pressed on the move: wait to see whether it is a tap or a hold
        hold.frames++;
        if (game.input.held('garage')) {
          hold.t += dt;
          if (hold.t >= HOLD_SECONDS) {
            hold = null;
            if (game.mode === 'roam' && !uiBusy()) quick.open({ held: true });
          }
        } else if (hold.frames > 2) {
          hold = null;
          if (speedKmh() > STOP_KMH) {
            stopFirst();
            sound('error');
          } else garage.open();
        }
      }
      const pad = game.input?.pad;
      const padQuick = !!(pad && pad.buttons[PAD_QUICK_BUTTON] && pad.buttons[PAD_QUICK_BUTTON].pressed);
      if (padQuick && !padQuickPrev && ui && !uiBusy() && game.mode === 'roam' && !testDrive && !quick.isOpen) quick.open({ pad: true });
      padQuickPrev = padQuick;

      if (testDrive) {
        testDrive.t -= game.time.simDt ?? dt;
        updateChip();
        if (testDrive.t <= 0) {
          toast('Test drive over', 'info', 1800);
          endTestDrive();
        }
      }
      showroom.update(dt);
      quick.update(dt);
    },

    lateUpdate(dt) {
      if (!showroom) return;
      showroom.lateUpdate(dt);
      thumbs.update(!game.paused);
    },

    stats() {
      return {
        cars: roster.CARS.length, standin: roster.standin, showroom: showroom ? showroom.stats() : null,
        thumbs: thumbs ? thumbs.stats() : null, quick: quick ? quick.isOpen : false, testDrive: testDrive ? Math.ceil(testDrive.t) : 0,
      };
    },

    dispose() {
      for (const off of offs.splice(0)) off();
      if (testDrive) endTestDrive({ reopen: false, inPlace: true });
      quick?.dispose();
      showroom?.dispose();
      thumbs?.dispose();
      layer?.remove();
    },
  };

  garage.quickSpawn = {
    open: (o) => (quick ? quick.open(o) : false),
    close: () => quick?.close(),
    get isOpen() {
      return !!quick && quick.isOpen;
    },
  };
  return garage;
}
