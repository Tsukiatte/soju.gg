// UBC Kart: boot, menus, HUD, results and glue between the campus world, the race and the profile.
import * as THREE from '../vendor/three.module.min.js';
import { makeTrack, sitOn, drawOutline, makeCorridor } from './track.js?v=c712557722';
import { createRace, ITEMS as RACE_ITEMS, makeParticles } from './race.js?v=c712557722';
import * as A from './audio.js?v=c712557722';
import * as Pf from './profile.js?v=c712557722';
import { ITEMS, BY_ID, RARITY, SLOTS, DEFAULT_EQUIP, buildKart, animateKart, swatchCss, iconFor, priceOf } from './cosmetics.js?v=c712557722';
import { Net, connect, send, on, setHello, SERVER_URL } from './net.js?v=c712557722';
import { initInput, read as readInput, state as inputState } from './input.js?v=c712557722';

const $ = (id) => document.getElementById(id);
if (window.UBC_KART_ONLY) $('modeLink')?.remove(); // kart only for now (config.js): no way back to the Wander start screen
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const frame = () => new Promise((r) => { requestAnimationFrame(r); setTimeout(r, 60); }); // the timer keeps boot moving in a background tab
const qs = new URLSearchParams(location.search);
const P = () => Pf.P;

// ---------- renderer / scene ----------
const renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true, powerPreference: 'high-performance' });
// Graphics trouble is shown on the page, not only in the console, so it can be read (and screenshotted) on a phone.
const gfx = { errs: [], lost: 0 };
function gfxSay(msg) { if (gfx.errs.length < 3) gfx.errs.push(msg); let el = $('gfxErr'); if (!el) { el = document.createElement('div'); el.id = 'gfxErr'; el.onclick = () => el.remove(); document.body.appendChild(el); } el.textContent = 'Graphics problem (tap to hide):\n' + gfx.errs.join('\n'); }
function gfxInfo() { try { const gl = renderer.getContext(), x = gl.getExtension('WEBGL_debug_renderer_info'); return (x ? gl.getParameter(x.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) + ' · max texture ' + gl.getParameter(gl.MAX_TEXTURE_SIZE) + ' · ' + renderer.capabilities.precision + ' (' + gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT).precision + ' bit)' + (navigator.deviceMemory ? ' · ' + navigator.deviceMemory + ' GB' : '') + (gfx.lost ? ' · context lost ' + gfx.lost + 'x' : '') + (gfx.errs.length ? ' · ' + gfx.errs.length + ' shader error(s)' : ''); } catch { return 'unknown'; } }
renderer.debug.onShaderError = (gl, program, vs, fsh) => { const log = (gl.getProgramInfoLog(program) || '') + ' ' + (gl.getShaderInfoLog(vs) || '') + ' ' + (gl.getShaderInfoLog(fsh) || ''); console.error('shader error', log); gfxSay('Shader failed: ' + log.trim().slice(0, 260)); };
$('view').addEventListener('webglcontextlost', (e) => { e.preventDefault(); gfx.lost++; gfxSay('The graphics context was lost (the device ran out of graphics memory). Trying to restore it; if the picture stays black, reload the page and set Graphics to Low in Settings.'); });
$('view').addEventListener('webglcontextrestored', () => { const el = $('gfxErr'); if (el && !gfx.errs.some((x) => x.startsWith('Shader'))) el.remove(); });
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(62, 1, 0.3, 9000);
scene.fog = new THREE.FogExp2(0xcfe3f2, 0.0007);
const hemi = new THREE.HemisphereLight(0xdfeeff, 0x6f7a5c, 1.2), sun = new THREE.DirectionalLight(0xfff2dc, 2.4); sun.position.set(-300, 500, 200); scene.add(hemi, sun);
const skyGeo = new THREE.SphereGeometry(8000, 24, 14); skyGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(skyGeo.attributes.position.count * 3), 3));
const sky = new THREE.Mesh(skyGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false })); sky.renderOrder = -10; sky.frustumCulled = false; scene.add(sky);
const mountains = (() => { const pos = [], col = [], idx = [], c = new THREE.Color(); let q = 11; const rnd = () => (q = (q * 16807) % 2147483647) / 2147483647;
  for (const [R, top, lo, hi, snow] of [[8200, 1150, '#8fa6c4', '#7089ad', 0.62], [7300, 620, '#5d7896', '#3f5c78', 2]]) { const N = 150, ph = [rnd() * 9, rnd() * 9, rnd() * 9, rnd() * 9], base = pos.length / 3;
    for (let i = 0; i <= N; i++) { const t = i / N, a = (t - 0.5) * 3.3, x = Math.sin(a) * R, z = -Math.cos(a) * R, fade = Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, t))), 0.45);
      let hgt = 0.34 + 0.3 * Math.sin(t * 11 + ph[0]) * Math.sin(t * 5.3 + ph[1]) + 0.22 * Math.abs(Math.sin(t * 23 + ph[2])) + 0.1 * Math.sin(t * 61 + ph[3]) + (rnd() - 0.5) * 0.12; hgt = Math.max(0.08, hgt) * top * fade;
      for (const [y, k] of [[-120, 0], [hgt * 0.62, 0.62], [hgt, 1]]) { pos.push(x, y, z); if (k > snow && hgt > top * 0.5) c.set('#f4f7fb'); else c.set(lo).lerp(new THREE.Color(hi), k); col.push(c.r, c.g, c.b); } }
    for (let i = 0; i < N; i++) for (let j = 0; j < 2; j++) { const p = base + i * 3 + j; idx.push(p, p + 3, p + 1, p + 1, p + 3, p + 4); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, depthWrite: false, depthTest: false, side: THREE.DoubleSide })); m.renderOrder = -9; m.frustumCulled = false; scene.add(m); return m; })();
const SKIES = {
  day: { top: '#3f86d8', hor: '#d3e8f8', fog: '#cfe3f2', sun: '#fff2dc', si: 2.4, hi: 1.2, night: 0 },
  golden: { top: '#3d6cb4', hor: '#ffd3a0', fog: '#f1d3ae', sun: '#ffc78a', si: 2.3, hi: 1.0, night: 0.15 },
  dusk: { top: '#232a5c', hor: '#f0916c', fog: '#b98a86', sun: '#ff9a66', si: 1.7, hi: 0.85, night: 0.75 },
};
const TRACK_SKY = { flagpole: 'day', marine: 'golden', thunderbird: 'dusk', boulevard: 'day', grandtour: 'day' };
let skyNow = null, world = null;
renderer.localClippingEnabled = true; // the terrain cuts the flat far land away inside the survey
const gy = (x, z) => world && world.groundY ? world.groundY(x, z) : 0; // real ground height in metres
function setSky(name, storm = 0) {
  const s = SKIES[name] || SKIES.day, top = new THREE.Color(s.top), hor = new THREE.Color(s.hor), c = new THREE.Color(), pos = skyGeo.attributes.position, col = skyGeo.attributes.color, grey = new THREE.Color('#566070');
  for (let i = 0; i < pos.count; i++) { const t = Math.pow(Math.max(0, pos.getY(i) / 8000), 0.55); c.copy(hor).lerp(top, t).lerp(grey, storm * 0.75); col.setXYZ(i, c.r, c.g, c.b); }
  mountains.material.color.set(s.hor).lerp(new THREE.Color('#ffffff'), 0.55 - s.night * 0.35).lerp(grey, storm * 0.6); // hazed toward the horizon colour, darker at dusk
  col.needsUpdate = true; scene.fog.color.set(s.fog).lerp(grey, storm * 0.7); stormNow = storm; scene.fog.density = Q().fog + storm * 0.0016;
  sun.color.set(s.sun); sun.intensity = s.si * (1 - storm * 0.55); hemi.intensity = s.hi * (1 - storm * 0.3);
  if (skyNow !== name && world && world.setNight) { try { world.setNight(s.night); } catch { /* optional */ } } skyNow = name;
}
// Graphics quality: pixel ratio, how far the campus is drawn (world.cull hides far tiles) and fog thick enough to
// hide the pop-in at that distance. The kart mode never renders shadow maps (karts use blob shadows) at any level.
const QUALITY = { low: { pr: 1, dist: 420, lod: 60, fog: 0.0036 }, medium: { pr: 1.5, dist: 1000, lod: 130, fog: 0.0016 }, high: { pr: 2, dist: 2600, lod: 230, fog: 0.0007 } };
let quality = 'auto', autoLevel = null, stormNow = 0, cullN = 0, slowT = 0, fastN = 0;
function guessLevel() { const cores = navigator.hardwareConcurrency || 4, mem = navigator.deviceMemory || 4, touchy = document.body.classList.contains('touch'); return touchy ? (cores <= 4 || mem <= 3 ? 'low' : 'medium') : (cores >= 8 && mem >= 8 ? 'high' : cores <= 2 || mem <= 2 ? 'low' : 'medium'); }
const level = () => quality === 'auto' ? (autoLevel || (autoLevel = guessLevel())) : (QUALITY[quality] ? quality : 'medium');
const Q = () => QUALITY[level()];
// what is underfoot, from the world's own map picture (2 m cells; roads are drawn white and paths cream on it): 0 = a mapped road or path, 1 = anything else (grass, dirt, open plaza)
let surf = null;
function buildSurface() { try { const m = world && world.mapCanvas; if (!m) return; const K = 1, c = document.createElement('canvas'); c.width = Math.ceil(m.width / K); c.height = Math.ceil(m.height / K); const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(m, 0, 0, c.width, c.height); const d = g.getImageData(0, 0, c.width, c.height).data, a = new Uint8Array(c.width * c.height); for (let i = 0; i < a.length; i++) { const r = d[i * 4], gr = d[i * 4 + 1], b = d[i * 4 + 2]; a[i] = r >= 250 && gr >= 250 || (r > 236 && r - b > 12) ? 0 : 1; } surf = { a, w: c.width, h: c.height, k: world.MS / K, x0: world.bounds[0], z0: world.bounds[1] }; } catch (e) { console.warn('surface map unavailable', e); } }
function surfaceAt(x, z) { if (!surf) return 1; const px = Math.floor((x - surf.x0) * surf.k), pz = Math.floor((z - surf.z0) * surf.k); return px < 0 || pz < 0 || px >= surf.w || pz >= surf.h ? 1 : surf.a[pz * surf.w + px]; }
function cullWorld() { if (world && world.cull) { try { world.cull(camera.position.x, camera.position.z, Q().dist, Q().lod); } catch { /* older world.js */ } } }
// on Auto, a race that keeps running under ~27 fps steps the level down once and stays there
function watchFps(dt) { if (quality !== 'auto' || G.state !== 'race' || G.paused || document.hidden) { slowT = 0; return; } if (dt > 0.037) slowT += dt; else if (++fastN > 30) { fastN = 0; slowT = Math.max(0, slowT - 0.5); } if (slowT > 3) { slowT = 0; const l = level(); if (l !== 'low') { autoLevel = l === 'high' ? 'medium' : 'low'; applySettings(); } } }
function resize() { const pr = Math.min(devicePixelRatio || 1, Q().pr); renderer.setPixelRatio(pr); renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', resize);

// ---------- state ----------
const G = { state: 'boot', tab: 'play', mode: 'practice', armShield: false, rated: null, raceShield: false, dropped: false, buying: false, trackId: 'flagpole', tracks: [], track: null, race: null, paused: false, showKart: null, preview: null, lockerSlot: 'kart', lbTab: 'ranked', lb: {}, online: null, podium: null, runId: 0, t: 0, last: null, queueAt: 0 };
const trackDef = (id) => G.tracks.find((t) => t.id === id) || G.tracks[0];
const hello = () => setHello({ id: P().id, name: P().name, rr: P().rr, level: P().level, equip: P().equip });
const toast = (text) => { const d = document.createElement('div'); d.className = 'mtoast'; d.textContent = text; $('menuToasts').append(d); setTimeout(() => d.remove(), 3000); };
const botEquip = (seed) => { const pick = (slot, k) => { const l = ITEMS.filter((i) => i.slot === slot && i.id !== 't_none'); return l[(seed * (k + 3) + k * 7) % l.length].id; }; return { kart: pick('kart', 1), hat: seed % 3 === 0 ? 'h_none' : pick('hat', 2), trail: seed % 4 === 0 ? pick('trail', 3) : 't_none', horn: pick('horn', 4) }; };
const safeEquip = (e) => { const o = { ...DEFAULT_EQUIP }; for (const k in o) if (e && BY_ID[e[k]] && BY_ID[e[k]].slot === k) o[k] = e[k]; return o; };

// Which campus landmarks does each circuit pass? Measured against the live world (world.landmarks) so the
// list always matches what is actually built: a landmark counts when its edge is within 60 m of the racing line.
const LM_VIEW = 60, lmShort = (n) => n.replace(/ (Learning Centre|Building|Tallwood House|Sciences Centre)$/, (m) => m === ' Sciences Centre' ? ' Sciences' : '');
function findLandmarks() {
  const list = (world && world.landmarks) || [];
  for (const t of G.tracks) {
    t.landmarks = [];
    for (const l of list) {
      let d = 1e9, bi = 0; for (let i = 0; i < t.pts.length; i += 2) { const q = Math.hypot(t.pts[i] - l.x, t.pts[i + 1] - l.z); if (q < d) { d = q; bi = i / 2; } }
      const edge = Math.max(0, d - Math.max(0, (l.r || 26) - 16)); if (edge <= LM_VIEW) t.landmarks.push({ name: l.name, short: lmShort(l.name), s: bi * t.length / (t.pts.length / 2), d: Math.round(d), edge: Math.round(edge) });
    }
    t.landmarks.sort((a, b) => a.s - b.s);
  }
}
function landmarkCallout() {
  const R = G.race.R, me = R.me, L = G.track.L, list = G.track.def.landmarks; if (!me || !list || R.phase !== 'race') return;
  for (const l of list) { let ds = (me.s - l.s) % L; if (ds > L / 2) ds -= L; if (ds < -L / 2) ds += L; if (ds > -25 && ds < 110 && !G.seenLm.has(l.name) && R.time - G.lmAt > 2) { G.seenLm.add(l.name); G.lmAt = R.time; const el = $('lmCall'); el.innerHTML = `<small>PASSING</small>${esc(l.name)}`; el.classList.remove('show'); void el.offsetWidth; el.classList.add('show'); A.ui('landmark'); break; } }
}
function setTrack(id) {
  if (G.track && G.track.def.id === id) return; if (G.track) G.track.dispose();
  G.trackId = id; G.track = makeTrack(trackDef(id), scene, gy); setSky(TRACK_SKY[id] || 'day'); placeShowKart(); G.miniBg = null;
}
function placeShowKart(equip) {
  if (G.showKart) { scene.remove(G.showKart); G.showKart = null; }
  if (!G.track || G.state !== 'menu') return;
  const k = buildKart(equip || P().equip, 3), p = G.track.at(G.track.L - 12, 0, {}); p.y = gy(p.x, p.z); sitOn(k, gy, p.x, p.z, p.h, 1.3, 0.8); scene.add(k); G.showKart = k; G.showAt = p;
}

// ---------- top bar / nav ----------
const TABS = [['play', 'PLAY'], ['locker', 'LOCKER'], ['shop', 'SHOP'], ['pass', 'PASS'], ['missions', 'MISSIONS'], ['ranks', 'RANKS'], ['settings', 'SETTINGS']];
function renderTop() {
  const p = P(), ms = Pf.missionList(), dots = { pass: Pf.PASS.some((_, i) => i < Pf.passTier() && !p.passClaimed.includes(i)), missions: [...ms.daily, ...ms.weekly].some((m) => m.ready), shop: p.caches > 0 };
  if (!p.shields) G.armShield = false;
  $('nav').innerHTML = TABS.map(([id, label]) => `<button data-tab="${id}" data-snd="tab" class="${G.tab === id ? 'on' : ''}">${label}${dots[id] ? '<i class="dot"></i>' : ''}</button>`).join('');
  $('wallet').innerHTML = `<span class="chip" title="Sprockets"><i class="coin"></i>${p.coins.toLocaleString()}</span>`;
  $('card').innerHTML = `${Pf.rankBadge(p.rr, 38)}<div style="min-width:0"><div class="nm">${esc(p.name)} <span class="lvl">LV ${p.level}</span></div><div class="tt">${Pf.rankOf(p.rr).name} · ${Pf.rankOf(p.rr).into} RR · ${esc(p.title)}</div><div class="xpbar"><i style="width:${Math.round(p.xp / Pf.levelNeed(p.level) * 100)}%"></i></div></div>`;
  const st = $('netStatus'); st.style.display = 'block'; st.textContent = Net.state === 'online' ? `● Online · ${Net.online} connected` : Net.state === 'connecting' ? '○ Connecting…' : Net.off ? '○ Multiplayer is not switched on for this site yet: solo racing and local records' : '○ Offline: solo racing and local records';
  st.style.color = Net.state === 'online' ? 'var(--good)' : 'var(--dim)';
}
const itemCard = (it, o = {}) => `<button class="item ${o.on ? 'on' : ''} ${o.locked ? 'locked' : ''}" style="--rc:${RARITY[it.rarity].color}" data-act="${o.act}" data-id="${it.id}" data-price="${o.price ?? ''}" data-snd="none" data-prev="${it.id}">${o.tag ? `<span class="tag">${o.tag}</span>` : ''}<div class="sw" style="${it.slot === 'kart' ? `background:${swatchCss(it)}` : ''}">${it.slot === 'kart' ? '' : iconFor(it)}</div><div class="n">${esc(it.name)}</div><div class="r">${RARITY[it.rarity].name}</div>${o.foot ? `<div class="p">${o.foot}</div>` : ''}</button>`;
const srcText = (it) => it.src === 'shop' ? 'Shop' : it.src === 'pass' ? 'Season pass' : it.src === 'level' ? 'Level reward' : '';
const rewardIcon = (r) => r.t === 'coins' ? '<i class="coin" style="width:26px;height:26px"></i>' : r.t === 'cache' ? '🎁' : r.t === 'title' ? '🏷️' : (BY_ID[r.id].slot === 'kart' ? `<span style="width:34px;height:26px;border-radius:7px;display:block;background:${swatchCss(BY_ID[r.id])}"></span>` : iconFor(BY_ID[r.id]));

// ---------- tabs ----------
const VIEWS = {
  play() {
    const p = P(), on = Net.state === 'online', r = Pf.rankOf(p.rr);
    return `<h2>Pick a circuit</h2><p class="sub">Five loops stitched from real UBC streets, each one past landmarks you will recognise. Eight karts, one umbrella.</p>
    <div class="seg">${[['practice', 'Play'], ['trial', 'Time Trial']].map(([m, l]) => `<button data-act="mode" data-id="${m}" data-snd="tab" class="${G.mode === m ? 'on' : ''}">${l}</button>`).join('')}</div>
    ${carousel(G.trackId, true, 'track')}
    <div class="playrow">${G.mode === 'trial' ? '<button class="btn pri big" data-act="solo" data-snd="confirm">START TRIAL</button>' : `<button class="btn pri big" data-act="online" data-snd="confirm" ${on ? '' : 'disabled'}>PLAY</button><button class="btn sec big" data-act="solo" data-snd="confirm">VS BOTS</button>`}</div>
    <div class="playrow friends"><button class="btn" data-act="roomCreate" data-snd="confirm" ${on ? '' : 'disabled'}>CREATE ROOM</button><button class="btn" data-act="roomJoinAsk" data-snd="open" ${on ? '' : 'disabled'}>JOIN WITH CODE</button></div>
    <p class="hint" style="margin-top:6px">Rooms are for friends: share the 4-letter code, the host picks the circuit and starts, bots fill empty seats. Room races never change your rating.${on ? '' : Net.off ? ' Multiplayer is not switched on for this site yet.' : ' The game server is not reachable right now.'}</p>
    <div class="shieldrow ${G.armShield ? 'armed' : ''}">${shieldIcon(30)}<div style="flex:1;min-width:0"><b>Rank Shield${p.shields === 1 ? '' : 's'}: ${p.shields} / ${Pf.SHIELD_CAP}</b><small>${G.armShield ? 'Armed. Your next ranked race will not change your rating.' : p.shields ? 'Arm one and your next ranked race will not touch your rating.' : 'Buy one in the shop to race ranked with no rating on the line.'}</small></div>${p.shields ? `<button class="btn sm ${G.armShield ? 'pri' : ''}" data-act="arm" data-snd="none">${G.armShield ? 'Armed ✓' : 'Arm'}</button>` : '<button class="btn sm" data-tab="shop" data-snd="tab">Shop</button>'}</div>
    <p class="hint">Online races are ranked: finish high to gain rating, low to lose it, from your very first race. You are <b style="color:${r.color}">${r.name}</b> (${r.into} RR). ${G.mode === 'trial' ? 'Time Trial: empty track, three Espresso shots, chase your best lap.' : 'Play puts you straight in the ranked queue. VS BOTS is a solo race for XP and Sprockets, rating untouched.'}${on ? '' : Net.off ? '<br>Multiplayer is not switched on for this site yet, so ranked races and rooms are unavailable. VS BOTS and Time Trial work.' : '<br>Ranked needs the game server: <kbd>node kart/server/server.mjs</kbd>'}</p>
    <p class="hint"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> or arrows to drive · <kbd>Space</kbd> hold to drift, release for a boost · <kbd>E</kbd> item · <kbd>H</kbd> horn · <kbd>Q</kbd> jump (clears low walls and rails) · <kbd>R</kbd> or STUCK? to get back on the course · <kbd>Esc</kbd> pause. Hold the throttle just after “2” for a launch boost.</p>`;
  },
  locker() {
    const p = P(), slot = G.lockerSlot;
    const seg = `<div class="seg">${[...Object.entries(SLOTS), ['title', 'Title']].map(([s, l]) => `<button data-act="slot" data-id="${s}" data-snd="tab" class="${slot === s ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    if (slot === 'title') return `<h2>Locker</h2><p class="sub">Titles show on your player card.</p>${seg}<h3>Titles</h3><div style="display:flex;flex-wrap:wrap;gap:8px">${p.titles.map((t) => `<button class="btn sm" data-act="title" data-id="${esc(t)}" data-snd="none" style="${p.title === t ? 'border-color:var(--acc);color:var(--acc)' : ''}">${esc(t)}</button>`).join('')}</div><p class="hint">More titles come from the season pass.</p>`;
    const list = ITEMS.filter((i) => i.slot === slot), own = list.filter((i) => p.owned.includes(i.id)), lock = list.filter((i) => !p.owned.includes(i.id));
    return `<h2>Locker</h2><p class="sub">Hover to preview on your kart, click to equip.${slot === 'horn' ? ' Click a horn to hear it.' : ''}</p>${seg}
    <h3>Owned · ${own.length}/${list.length}</h3><div class="grid">${own.map((i) => itemCard(i, { act: 'equip', on: p.equip[slot] === i.id, tag: p.equip[slot] === i.id ? 'ON' : '' })).join('')}</div>
    ${lock.length ? `<h3>Not yet yours</h3><div class="grid">${lock.map((i) => itemCard(i, { act: i.src === 'shop' ? 'view' : 'locked', locked: true, price: priceOf(i), foot: i.src === 'shop' ? `<i class="coin"></i>${priceOf(i)}` : srcText(i) })).join('')}</div>` : ''}`;
  },
  shop() {
    const p = P(), feat = Pf.featured(), hrs = Math.ceil(Pf.missionList().dailyReset / 3600000);
    const rest = ITEMS.filter((i) => i.src === 'shop' && !p.owned.includes(i.id));
    return `<h2>Shop</h2><p class="sub">Everything is bought with Sprockets you earn by racing. No real money, ever.</p>
    <div class="cache"><div class="box">★</div><div style="flex:1"><b style="font-size:17px">Mystery Cache</b><div style="color:var(--dim);font-size:13px">One random item you don’t own yet. Rarer is… rarer.</div><div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn sm pri" data-act="opencache" data-snd="none" ${p.caches ? '' : 'disabled'}>Open (${p.caches})</button><button class="btn sm" data-act="buycache" data-snd="none"><i class="coin"></i>${Pf.CACHE_PRICE}</button></div></div></div>
    <div class="cache shieldcard"><div class="box">${shieldIcon(40, '#fff')}</div><div style="flex:1"><b style="font-size:17px">Rank Shield</b><div style="color:var(--dim);font-size:13px">Arm it before a ranked race and that race neither adds nor removes rating. XP, Sprockets and missions still count. Used up when the race starts.</div><div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap;align-items:center"><button class="btn sm pri" data-act="buyshield" data-snd="none" ${Net.state === 'online' && p.shields < Pf.SHIELD_CAP && p.shieldWeekLeft > 0 ? '' : 'disabled'}><i class="coin"></i>${Pf.SHIELD_PRICE}</button><span style="font-size:13px;font-weight:700">Owned ${p.shields} / ${Pf.SHIELD_CAP}</span><span style="font-size:12px;color:var(--dim)">${Net.state !== 'online' ? 'Connect to the game server to buy' : p.shields >= Pf.SHIELD_CAP ? 'You are carrying the maximum' : p.shieldWeekLeft > 0 ? `${p.shieldWeekLeft} more this week` : 'Weekly limit reached, back on Monday'}</span></div></div></div>
    <h3>Featured today · 25% off · new in ${hrs}h</h3><div class="grid">${feat.map((f) => p.owned.includes(f.item.id) ? itemCard(f.item, { act: 'locked', locked: true, foot: 'Owned' }) : itemCard(f.item, { act: 'view', price: f.price, tag: '-25%', foot: `<s>${priceOf(f.item)}</s><i class="coin"></i>${f.price}` })).join('')}</div>
    <h3>All items</h3><div class="grid">${rest.map((i) => itemCard(i, { act: 'view', price: priceOf(i), foot: `<i class="coin"></i>${priceOf(i)}` })).join('') || '<p class="hint">You own the whole shop. Respect.</p>'}</div>`;
  },
  pass() {
    const p = P(), s = Pf.seasonInfo(), tier = Pf.passTier(), into = tier >= Pf.PASS.length ? Pf.PASS_XP : p.passXp - tier * Pf.PASS_XP, ready = Pf.PASS.filter((_, i) => i < tier && !p.passClaimed.includes(i)).length;
    return `<h2>Season ${s.i + 1}: ${s.name}</h2><p class="sub">${s.daysLeft} days left · every tier is free · earn pass XP from races and missions.</p>
    <div style="display:flex;justify-content:space-between;font-weight:800;margin-bottom:6px"><span>Tier ${Math.min(tier, Pf.PASS.length)} / ${Pf.PASS.length}</span><span style="color:var(--dim)">${tier >= Pf.PASS.length ? 'Complete' : `${into} / ${Pf.PASS_XP} XP`}</span></div><div class="bar"><i style="width:${into / Pf.PASS_XP * 100}%"></i></div>
    <div style="margin:12px 0 4px"><button class="btn sm pri" data-act="claimall" data-snd="none" ${ready ? '' : 'disabled'}>Claim ${ready || ''} reward${ready === 1 ? '' : 's'}</button></div>
    <div class="passrow" id="passRow">${Pf.PASS.map((r, i) => { const got = p.passClaimed.includes(i), rdy = i < tier && !got; return `<div class="tier ${got ? 'got' : rdy ? 'ready' : i >= tier ? 'lock' : ''}" data-act="${rdy ? 'claim' : ''}" data-id="${i}" data-snd="none" style="${r.t === 'item' ? `border-top:3px solid ${RARITY[BY_ID[r.id].rarity].color}` : ''}"><div class="num">TIER ${i + 1}</div><div class="ic">${rewardIcon(r)}</div><div class="nm">${esc(Pf.describeReward(r))}</div><div class="num" style="color:${got ? 'var(--good)' : rdy ? 'var(--acc)' : 'var(--dim)'}">${got ? 'CLAIMED' : rdy ? 'CLAIM' : 'LOCKED'}</div></div>`; }).join('')}</div>
    <p class="hint">Titles, caches, Sprockets and eight pass-only cosmetics, ending in the Stormcrown paint at tier 30.</p>`;
  },
  missions() {
    const m = Pf.missionList(), row = (x) => `<div class="mission ${x.done ? 'done' : ''}"><div class="tx"><b>${esc(x.text)}</b><small>${x.stat === 'km' ? x.p.toFixed(1) : Math.floor(x.p)} / ${x.goal} · +${x.xp} XP · <i class="coin" style="vertical-align:-3px"></i> ${x.coins}</small><div class="bar"><i style="width:${x.p / x.goal * 100}%"></i></div></div>${x.done ? '<span style="color:var(--good);font-weight:800">Done</span>' : `<button class="btn sm ${x.ready ? 'pri' : ''}" data-act="mission" data-id="${x.kind}:${x.k}" data-snd="none" ${x.ready ? '' : 'disabled'}>Claim</button>`}</div>`;
    return `<h2>Missions</h2><p class="sub">Dailies reset in ${Math.ceil(m.dailyReset / 3600000)}h. Weeklies reset on Monday.</p><h3>Daily</h3>${m.daily.map(row).join('')}<h3>Weekly</h3>${m.weekly.map(row).join('')}`;
  },
  ranks() {
    const p = P(), tab = G.lbTab, r = Pf.rankOf(p.rr), srv = G.lb[tab === 'ranked' ? G.trackId : tab];
    const seg = `<div class="seg" style="flex-wrap:wrap">${[['ranked', 'Ranked'], ...G.tracks.map((t) => [t.id, t.name.split(' ')[0]])].map(([id, l]) => `<button data-act="lbtab" data-id="${id}" data-snd="tab" class="${tab === id ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    const src = `<p class="hint">${Net.state === 'online' ? 'Live from the game server.' : 'Offline: showing records saved on this device.'}</p>`;
    if (tab === 'ranked') {
      const rows = Net.state === 'online' && srv ? srv.ranked : [{ id: p.id, name: p.name, rr: p.rr, level: p.level }];
      return `<h2>Leaderboards</h2>${seg}<div style="display:flex;gap:14px;align-items:center;margin:16px 0 10px">${Pf.rankBadge(p.rr, 72)}<div><div style="font-size:22px;font-weight:900;font-style:italic;color:${r.color}">${r.name}</div><div style="color:var(--dim)">${r.into}${r.top ? '' : ' / 100'} RR · peak ${Pf.rankOf(p.peak).name} · ${p.shields} Rank Shield${p.shields === 1 ? '' : 's'}</div>${!r.top ? `<div class="bar" style="width:200px;margin-top:6px"><i style="width:${r.into}%"></i></div>` : ''}</div></div>
      <div class="ladder">${Pf.TIERS.map((t, i) => `<div class="${r.tier === i ? 'on' : ''}">${Pf.rankBadge(i * 300 + 200, 40)}<br>${t.name}</div>`).join('')}</div>
      <h3>Top racers</h3><table class="lb">${rows.map((x, i) => `<tr class="${x.id === p.id ? 'me' : ''}"><td>${i + 1}</td><td>${Pf.rankBadge(x.rr, 22)} ${esc(x.name)}</td><td>${Pf.rankOf(x.rr).name} · ${Math.round(x.rr)}</td></tr>`).join('') || '<tr><td></td><td style="color:var(--dim)">Finish a ranked race to appear here.</td><td></td></tr>'}</table>${src}`;
    }
    const rows = Net.state === 'online' && srv ? srv.laps.map((x) => ({ ...x, me: x.id === p.id })) : (p.laps[tab] || []);
    return `<h2>Leaderboards</h2>${seg}<h3>${esc(trackDef(tab).name)} · fastest laps</h3><table class="lb">${rows.map((x, i) => `<tr class="${x.me ? 'me' : ''}"><td>${i + 1}</td><td>${esc(x.name)}</td><td>${Pf.fmtTime(x.ms)}</td></tr>`).join('') || '<tr><td></td><td style="color:var(--dim)">No laps yet. Go set one.</td><td></td></tr>'}</table>${src}`;
  },
  settings() {
    const s = P().settings, sl = (k, l) => `<div class="set"><label>${l}</label><input type="range" min="0" max="1" step="0.05" value="${s[k]}" data-vol="${k}"></div>`, tg = (k, l, v) => `<div class="set"><label>${l}</label><button class="tog ${v ? 'on' : ''}" data-act="tog" data-id="${k}" data-snd="none"></button></div>`;
    return `<h2>Settings</h2><div class="set"><label>Racer name</label><input type="text" id="nameIn" maxlength="14" value="${esc(P().name)}"></div>
    ${sl('master', 'Master volume')}${sl('sfx', 'Race sounds')}${sl('ui', 'Menu sounds')}${sl('music', 'Music')}
    ${tg('shake', 'Screen shake', s.shake)}${tg('reduceMotion', 'Reduced motion (calmer camera, no speed streaks)', s.reduceMotion ?? matchMedia('(prefers-reduced-motion: reduce)').matches)}${tg('autoGas', 'Auto-accelerate on touch (off: push the stick forward to go)', s.autoGas === true)}
    <div class="set"><label>Graphics</label><div class="seg" style="width:250px">${['auto', 'low', 'medium', 'high'].map((q) => `<button data-act="quality" data-id="${q}" data-snd="tab" class="${s.quality === q ? 'on' : ''}">${q === 'medium' ? 'Med' : q[0].toUpperCase() + q.slice(1)}</button>`).join('')}</div></div>
    <p class="hint" style="margin-top:-2px">${s.quality === 'auto' ? `Auto is using <b>${level()}</b> on this device and drops a level if a race runs slowly.` : ''} Low draws the nearest 400 m of campus at 1× resolution with thicker haze; High draws the whole peninsula.<br><span style="opacity:.7">Graphics chip: ${esc(gfxInfo())}</span></p>
    <div class="set"><label>Traffic and obstacles (practice)</label><div class="seg" style="width:250px">${['off', 'light', 'normal', 'heavy'].map((q) => `<button data-act="traffic" data-id="${q}" data-snd="tab" class="${(s.traffic || 'normal') === q ? 'on' : ''}">${q[0].toUpperCase() + q.slice(1)}</button>`).join('')}</div></div>
    <p class="hint" style="margin-top:-2px">Cars, buses, parked trucks, cones, puddles, potholes and people on crossings. Ranked races pick the level from the lobby’s rating (light under Cedar, heavy from Orca); time trials are always clear.</p>
    <h3>About</h3><p class="hint">An original kart racer set on the UBC Vancouver campus. Map data © OpenStreetMap contributors (ODbL) and UBC Campus + Community Planning open geodata. Sound effects and music made with ElevenLabs. Game server: ${esc(SERVER_URL)}.</p>
    ${window.UBC_KART_ONLY ? '' : '<p class="hint"><a href="index.html" style="color:var(--acc2)">Walk the campus instead →</a></p>'}
    <button class="btn sm" data-act="reset" data-snd="none" style="margin-top:8px;color:var(--bad)">Reset all progress</button>`;
  },
};
function render() {
  if (G.state !== 'menu') return; renderTop();
  const panel = $('panel'), keep = panel.scrollTop, row = $('passRow') ? $('passRow').scrollLeft : null; panel.innerHTML = VIEWS[G.tab](); panel.scrollTop = keep;
  if (G.tab === 'pass') { const el = $('passRow'); el.scrollLeft = row ?? Math.max(0, (Pf.passTier() - 1) * 112 - 60); }
  if (G.tab === 'play') paintMaps(panel);
}
// circuit carousel: one large card per circuit (map, name, length, landmarks), arrows, dots; swipe and arrow keys step it.
// pick = false shows the same card with no controls (a room guest watching the host choose).
function carousel(sel, pick, act) {
  const n = G.tracks.length, i = Math.max(0, G.tracks.findIndex((t) => t.id === sel)), t = G.tracks[i], p = P(), dir = G.carDir || 0; G.carDir = 0;
  const arrow = (d, ch) => pick ? `<button class="carb" data-act="${act}" data-id="${G.tracks[(i + d + n) % n].id}" data-snd="tab" aria-label="${d < 0 ? 'Previous' : 'Next'} circuit">${ch}</button>` : '<span></span>';
  return `<div class="car ${pick ? '' : 'ro'}" data-car="${act}" data-cur="${t.id}" style="--tc:${t.theme}">${arrow(-1, '&#9664;')}
    <div class="carcard ${dir > 0 ? 'inR' : dir < 0 ? 'inL' : ''}"><canvas width="720" height="330" data-track="${t.id}"></canvas><b>${esc(t.name)}</b><span>${(t.length / 1000).toFixed(1)} km · ${t.laps} lap${t.laps > 1 ? 's' : ''} · <i class="stars">${'★'.repeat(t.difficulty)}</i> · Best lap ${Pf.fmtTime(p.bestLap[t.id])}</span><span class="lm">${t.landmarks && t.landmarks.length ? '◆ ' + t.landmarks.slice(0, 5).map((l) => esc(l.short)).join(' · ') + (t.landmarks.length > 5 ? ` +${t.landmarks.length - 5}` : '') : ''}</span></div>
    ${arrow(1, '&#9654;')}<div class="dots">${G.tracks.map((x, j) => pick ? `<button class="${j === i ? 'on' : ''}" data-act="${act}" data-id="${x.id}" data-snd="tab" aria-label="${esc(x.name)}"></button>` : `<i class="${j === i ? 'on' : ''}"></i>`).join('')}</div></div>`;
}
const carStep = (cur, id) => { const n = G.tracks.length, a = G.tracks.findIndex((t) => t.id === cur), b = G.tracks.findIndex((t) => t.id === id), d = (b - a + n) % n; return d === 0 ? 0 : d <= n / 2 ? 1 : -1; };
function stepCircuit(act, cur, d) { const n = G.tracks.length, i = G.tracks.findIndex((t) => t.id === cur); if (i < 0) return; A.ui('tab'); ACT[act](G.tracks[(i + d + n) % n].id); }
function paintMaps(root) {
  root.querySelectorAll('canvas[data-track]').forEach((c) => { const t = trackDef(c.dataset.track), g = c.getContext('2d'); g.fillStyle = '#18202d'; g.fillRect(0, 0, c.width, c.height); drawOutline(g, t, c.width, c.height, 22, { color: t.theme, width: 5, map: world && world.mapCanvas, mapOrigin: world && world.bounds, mapScale: world && world.MS, mapAlpha: 0.55 }); });
  const t = trackDef(G.trackId), pb = P().bestLap[t.id];
  $('sideInfo').innerHTML = G.tab === 'play' ? `<div class="big it" style="color:${t.theme}">${esc(t.name)}</div><div style="font-weight:700">${esc(t.roads)}</div><div style="opacity:.85;max-width:340px;margin-left:auto">${esc(t.blurb)}</div>${t.landmarks && t.landmarks.length ? `<div style="max-width:360px;margin:6px 0 0 auto;font-size:12.5px;font-weight:700"><span style="opacity:.7;letter-spacing:.1em;font-size:11px">LANDMARKS ON THIS LAP</span><br>${t.landmarks.map((l) => esc(l.name)).join(' · ')}</div>` : ''}${pb ? `<div style="margin-top:6px;font-weight:800">Your best lap ${Pf.fmtTime(pb)}</div>` : ''}` : '';
}
function go(tab) { G.tab = tab; G.preview = null; placeShowKart(); if (tab === 'ranks') send({ t: 'lb', track: G.lbTab === 'ranked' ? G.trackId : G.lbTab }); $('panel').scrollTop = 0; render(); }

// original glyph for the Rank Shield consumable: a padlocked road-sign shield
const shieldIcon = (s = 28, col = 'var(--acc2)') => `<svg width="${s}" height="${s}" viewBox="0 0 48 48" aria-hidden="true" style="flex:none"><path d="M24 4 L41 10 V25 C41 35 33 41 24 45 C15 41 7 35 7 25 V10 Z" fill="none" stroke="${col}" stroke-width="3.5" stroke-linejoin="round"/><rect x="16.5" y="22" width="15" height="11.5" rx="2.5" fill="${col}"/><path d="M19.5 22 V18.5 a4.5 4.5 0 0 1 9 0 V22" fill="none" stroke="${col}" stroke-width="3"/></svg>`;

// ---------- reveal / item card ----------
function showCard(it, o = {}) {
  const el = $('reveal'), rc = RARITY[it.rarity].color, tier = Object.keys(RARITY).indexOf(it.rarity); el.style.setProperty('--rc', rc); el.classList.remove('hidden');
  el.querySelector('.rays').style.display = o.reveal ? '' : 'none';
  const card = $('revCard'); card.style.animation = 'none'; void card.offsetWidth; card.style.animation = '';
  card.innerHTML = `<div class="sw" style="${it.slot === 'kart' ? `background:${swatchCss(it)}` : ''}">${it.slot === 'kart' ? '' : iconFor(it)}</div><div class="r">${RARITY[it.rarity].name} ${SLOTS[it.slot]}</div><div class="n">${esc(it.name)}</div><div class="s">${o.sub || ''}</div><div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">${(o.buttons || []).map((b, i) => `<button class="btn ${b.pri ? 'pri' : ''}" data-b="${i}" data-snd="none" ${b.disabled ? 'disabled' : ''}>${b.label}</button>`).join('')}</div>`;
  card.querySelectorAll('[data-b]').forEach((b) => { b.onclick = () => { const x = o.buttons[+b.dataset.b]; if (x.keep !== true) closeCard(); x.fn && x.fn(); }; });
  if (o.reveal) A.ui('reveal', tier); else A.ui('open');
  if (it.slot !== 'horn') { G.preview = { ...P().equip, [it.slot]: it.id }; placeShowKart(G.preview); } else if (o.reveal) setTimeout(() => A.horn(it.id), 900);
}
function closeCard() { $('reveal').classList.add('hidden'); G.preview = null; placeShowKart(); render(); }
function revealItem(it, sub = 'Added to your locker') { return new Promise((res) => showCard(it, { reveal: true, sub, buttons: [{ label: 'Equip now', pri: true, fn: () => { Pf.equip(it.id); A.ui('equip'); hello(); res(); } }, { label: 'Nice', fn: () => { A.ui('confirm'); res(); } }] })); }
async function grantFx(r) { if (r.t === 'item') await revealItem(BY_ID[r.id]); else { A.ui(r.t === 'coins' ? 'coin' : 'claim'); toast(`+ ${Pf.describeReward(r)}`); } }

// ---------- menu actions ----------
const ACT = {
  mode(id) { G.mode = id; render(); }, track(id) { if (id === G.trackId) return; G.carDir = carStep(G.trackId, id); setTrack(id); render(); }, slot(id) { G.lockerSlot = id; render(); }, lbtab(id) { G.lbTab = id; send({ t: 'lb', track: id === 'ranked' ? G.trackId : id }); render(); },
  solo() { startRace(null); }, online() { queueUp(); },
  roomCreate() { createRoom(); }, roomJoinAsk() { askCode(); }, roomJoin() { joinRoom($('codeIn') ? $('codeIn').value : ''); },
  roomLeave() { send({ t: 'room', op: 'leave' }); G.room = null; closeRoom(); }, roomClose() { closeRoom(); },
  roomStart() { send({ t: 'room', op: 'start' }); }, roomTrack(id) { const r = G.room; if (!r || !r.host || r.racing || id === r.track) return; G.carDir = carStep(r.track, id); r.track = id; send({ t: 'room', op: 'track', track: id }); renderRoom(); },
  roomCopy() { const c = G.room && G.room.code; if (c && navigator.clipboard) navigator.clipboard.writeText(c).then(() => toast('Code copied'), () => {}); },
  roomName() { G.renaming = true; renderRoom(); const i = $('roomNameIn'); if (i) { i.focus(); i.select(); } },
  roomNameCancel() { G.renaming = false; renderRoom(); },
  roomNameSave() { const i = $('roomNameIn'); const v = (i ? i.value : '').replace(/[^\p{L}\p{N} _.\-']/gu, '').trim().slice(0, 14); G.renaming = false;
    if (v && v !== P().name) { P().name = v; Pf.save(); send({ t: 'name', name: v }); renderTop(); toast('Name changed'); } renderRoom(); },
  roomInvite() { const c = G.room && G.room.code; if (!c) return; const url = inviteUrl(c), text = `Race me in UBC Kart! Room ${c}`;
    if (navigator.share) navigator.share({ title: 'UBC Kart', text, url }).catch(() => {});
    else if (navigator.clipboard) navigator.clipboard.writeText(url).then(() => toast('Invite link copied'), () => toast(url)); else toast(url); },
  arm() { if (!P().shields) return A.ui('error'); G.armShield = !G.armShield; A.ui(G.armShield ? 'shieldArm' : 'shieldDisarm'); render(); },
  buyshield() { const p = P(); if (G.buying) return;
    if (Net.state !== 'online') { A.ui('error'); return toast('Rank Shields are sold by the game server: connect first'); }
    if (p.shields >= Pf.SHIELD_CAP) { A.ui('error'); return toast(`You can carry ${Pf.SHIELD_CAP} Rank Shields at most`); }
    if (p.coins < Pf.SHIELD_PRICE) { A.ui('error'); return toast(`You need ${Pf.SHIELD_PRICE - p.coins} more Sprockets`); }
    G.buying = true; setTimeout(() => { G.buying = false; }, 4000); send({ t: 'shield', op: 'buy' }); },
  equip(id) { const it = BY_ID[id]; Pf.equip(id); A.ui('equip'); if (it.slot === 'horn') A.horn(id); G.preview = null; placeShowKart(); hello(); render(); },
  title(id) { P().title = id; Pf.save(); A.ui('equip'); render(); },
  locked(id) { A.ui('error'); const it = BY_ID[id]; toast(P().owned.includes(id) ? 'Already in your locker' : `${it.name}: ${srcText(it)}`); },
  view(id, el) { const it = BY_ID[id], price = Number(el.dataset.price) || priceOf(it), can = P().coins >= price; if (it.slot === 'horn') A.horn(id);
    showCard(it, { sub: can ? 'Preview it on your kart, then make it yours.' : `You need ${price - P().coins} more Sprockets.`, buttons: [{ label: `<i class="coin"></i> Buy · ${price}`, pri: true, disabled: !can, keep: true, fn: () => { if (!Pf.buy(id, price)) return A.ui('error'); A.ui('purchase'); renderTop(); showCard(it, { reveal: true, sub: 'Purchased', buttons: [{ label: 'Equip now', pri: true, fn: () => { Pf.equip(id); A.ui('equip'); hello(); } }, { label: 'Keep shopping', fn: () => A.ui('back') }] }); } }, { label: 'Close', fn: () => A.ui('back') }] }); },
  buycache() { if (!Pf.buyCache()) { A.ui('error'); return toast('Not enough Sprockets'); } A.ui('purchase'); render(); },
  async opencache() { const r = Pf.openCache(); if (!r) return A.ui('error'); renderTop(); if (r.item) await revealItem(r.item, 'From a Mystery Cache'); else { A.ui('coin'); toast(`Nothing new left to find: +${r.coins} Sprockets`); } render(); },
  async claim(id) { const r = Pf.claimPass(+id); if (!r) return; await grantFx(r); render(); },
  async claimall() { const p = P(), list = Pf.PASS.map((_, i) => i).filter((i) => i < Pf.passTier() && !p.passClaimed.includes(i)); for (const i of list) { const r = Pf.claimPass(i); if (r) { await grantFx(r); await sleep(r.t === 'item' ? 0 : 160); } } render(); },
  async mission(id) { const [kind, k] = id.split(':'), r = Pf.claimMission(kind, +k); if (!r) return A.ui('error'); A.ui('mission'); toast(`+${r.xp} XP · +${r.coins} Sprockets`); for (const l of r.levelUps) await levelUpFx(l); render(); },
  tog(id) { const s = P().settings; s[id] = id === 'autoGas' ? s[id] !== true : id === 'reduceMotion' ? !(s[id] ?? matchMedia('(prefers-reduced-motion: reduce)').matches) : !s[id]; A.ui(s[id] ? 'toggleOn' : 'toggleOff'); Pf.save(); applySettings(); render(); },
  traffic(id) { P().settings.traffic = id; Pf.save(); render(); },
  quality(id) { P().settings.quality = id; Pf.save(); applySettings(); render(); },
  reset() { if (confirm('Erase your level, rank, locker and records on this device?')) { localStorage.removeItem('ubcKart.v1'); location.reload(); } },
};
async function levelUpFx(l) { A.ui('levelup'); toast(`Level ${l.level}!`); for (const r of l.rewards) if (r.t === 'item') await revealItem(BY_ID[r.id], `Level ${l.level} reward`); }
function applySettings() { const s = P().settings; A.setVolume(s); if (quality !== s.quality) autoLevel = null; quality = s.quality; if (skyNow) setSky(skyNow, stormNow); cullWorld(); const touchy = document.body.classList.contains('touch'); inputState.autoGas = s.autoGas === true; document.body.classList.toggle('manualgas', false); void touchy; resize(); }

// ---------- online ----------
function queueUp() { if (Net.state !== 'online') return; hello(); send({ t: 'queue', track: G.trackId, shield: G.armShield && P().shields > 0 }); G.queueAt = performance.now(); $('queue').classList.remove('hidden'); $('qText').textContent = 'Finding racers…'; $('qSub').textContent = `${trackDef(G.trackId).name} · Ranked`; $('qShield').classList.toggle('hidden', !(G.armShield && P().shields > 0)); A.ui('queue'); }
// ---------- private rooms: a 4-letter code, a lobby, the host starts ----------
const ROOM_WHY = { unknown: 'No room has that code. Check the four letters with your friend.', full: 'That room is full (8 racers).', racing: 'That room is mid-race. Try again when they are back in the lobby.', offline: 'The game server is not reachable, so rooms and ranked races are unavailable. Singleplayer still works.' };
const cleanCode = (v) => String(v || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
function closeRoom() { $('room').classList.add('hidden'); }
function createRoom() { if (Net.state !== 'online') return roomError('offline'); hello(); send({ t: 'room', op: 'create', track: G.trackId }); }
function joinRoom(code) { code = cleanCode(code); if (code.length !== 4) return askCode(code, 'A room code is four letters.'); if (Net.state !== 'online') return roomError('offline'); hello(); G.joining = code; send({ t: 'room', op: 'join', code }); }
function askCode(code = '', msg = '') {
  $('roomBox').innerHTML = `<h2 class="it" style="margin:0 0 6px">Join a room</h2><p style="color:var(--dim);margin:0 0 12px">Type the 4-letter code your friend sees.</p><input id="codeIn" maxlength="4" autocomplete="off" autocapitalize="characters" spellcheck="false" value="${esc(cleanCode(code))}" aria-label="Room code"><p class="rerr">${esc(msg)}</p><div class="rbtns"><button class="btn pri" data-act="roomJoin" data-snd="confirm">Join</button><button class="btn" data-act="roomClose" data-snd="back">Cancel</button></div>`;
  $('room').classList.remove('hidden'); const i = $('codeIn'); i.focus(); i.oninput = () => { i.value = cleanCode(i.value); }; i.onkeydown = (e) => { if (e.key === 'Enter') joinRoom(i.value); e.stopPropagation(); };
}
function roomError(why, code = '') { A.ui('error'); if (why === 'offline') { $('roomBox').innerHTML = `<h2 class="it" style="margin:0 0 6px">${Net.off ? 'Multiplayer is off' : 'Not connected'}</h2><p class="rerr" style="min-height:0">${Net.off ? 'Multiplayer is not switched on for this site yet, so rooms and ranked races are unavailable. Singleplayer still works.' : ROOM_WHY.offline}</p><div class="rbtns"><button class="btn pri" data-act="solo" data-snd="confirm">Race vs bots</button><button class="btn" data-act="roomClose" data-snd="back">Menu</button></div>`; $('room').classList.remove('hidden'); } else askCode(code, ROOM_WHY[why] || 'Could not join that room.'); }
const inviteUrl = (code) => new URL(`kart.html?play=join&code=${code}`, location.href).href;
function renderRoom() {
  const r = G.room; if (!r || G.state !== 'menu') return;
  const me = r.members.find((m) => m.you) || {}, host = r.host;
  const typing = G.renaming && $('roomNameIn') ? { v: $('roomNameIn').value, f: document.activeElement === $('roomNameIn') } : null; // keep a half-typed name across lobby updates
  $('roomBox').innerHTML = `<p class="rlab">ROOM CODE</p><button class="rcode it" data-act="roomCopy" data-snd="click" title="Copy the code">${esc(r.code)}</button><button class="btn sm" data-act="roomInvite" data-snd="click" style="margin:0 auto 8px;display:flex">${navigator.share ? 'Share invite link' : 'Copy invite link'}</button><p style="color:var(--dim);margin:0 0 12px">Send the link, or friends pick Multiplayer, then Join with code.</p>
    <div class="rlist">${r.members.map((m) => m.you && G.renaming ? `<div class="me rname"><input id="roomNameIn" maxlength="14" value="${esc(m.name)}" autocomplete="off" spellcheck="false"><button class="btn sm pri" data-act="roomNameSave" data-snd="confirm">Save</button><button class="btn sm" data-act="roomNameCancel" data-snd="back">Cancel</button></div>` : `<div class="${m.you ? 'me' : ''}"><span>${esc(m.name)}${m.you ? ' (you)' : ''}</span><i>${m.you && !m.racing ? '<button class="btn sm" data-act="roomName" data-snd="click">Change name</button> ' : ''}${m.host ? 'HOST' : m.racing ? 'racing' : 'LV ' + m.level}</i></div>`).join('')}<div class="bots"><span>Bots fill the other ${r.max - r.members.length} seat${r.max - r.members.length === 1 ? '' : 's'}</span><i></i></div></div>
    <p class="rlab">CIRCUIT${host ? '' : ' · the host chooses'}</p>${carousel(r.track, host && !r.racing, 'roomTrack')}
    <div class="rbtns">${r.racing ? '<button class="btn pri" disabled>Race in progress…</button>' : host ? '<button class="btn pri" data-act="roomStart" data-snd="confirm">Start race</button>' : '<button class="btn pri" disabled>Waiting for the host…</button>'}<button class="btn" data-act="roomLeave" data-snd="back">Leave room</button></div>`;
  $('room').classList.remove('hidden'); paintMaps($('roomBox'));
  const ni = $('roomNameIn'); if (ni) { if (typing) { ni.value = typing.v; if (typing.f) ni.focus(); } ni.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') ACT.roomNameSave(); if (e.key === 'Escape') ACT.roomNameCancel(); }; }
}
on('room', (m) => { if (!m.code) { G.room = null; return; } const first = !G.room || G.room.code !== m.code; if (!first && G.room.track !== m.track) G.carDir = carStep(G.room.track, m.track); G.room = m; G.joining = null; if (first) A.ui('match'); if (G.state === 'menu' && trackDef(m.track).id === m.track && G.trackId !== m.track) setTrack(m.track); renderRoom(); });
on('roomerr', (m) => { G.joining = null; roomError(m.why, m.code); });
on('profile', (m) => { Pf.syncRank(m); if (G.state === 'menu') render(); });
on('shield', (m) => { G.buying = false; if (m.ok) { Pf.shieldBought(m.shields, m.weekLeft); A.ui('shieldBuy'); toast('Rank Shield added. Arm it on the Play tab'); } else { Pf.syncRank(m); A.ui('error'); toast(m.why === 'week' ? 'Weekly Rank Shield limit reached' : `You can carry ${Pf.SHIELD_CAP} Rank Shields at most`); } if (G.state === 'menu') render(); });
on('rated', (m) => { G.rated = m; });
on('status', () => { if (G.state === 'menu') { renderTop(); if (G.tab === 'play') render(); } });
on('q', (m) => { $('qShield').classList.toggle('hidden', !m.shield); $('qSub').textContent = `${m.n} in queue · starting in about ${m.eta}s (bots fill empty seats)`; });
on('lb', (m) => { G.lb[m.track] = m; if (G.state === 'menu' && G.tab === 'ranks') render(); });
on('match', (m) => { $('queue').classList.add('hidden'); closeRoom(); A.ui('match'); setTrack(m.track); startRace(m); if (m.shields != null) Pf.syncRank({ shields: m.shields }); G.armShield = false; if (m.shield) { G.raceShield = true; $('hudShield').classList.remove('hidden'); setTimeout(() => { if (G.raceShield && G.state === 'race') { A.ui('shieldUse'); hudToast({ text: 'Rank Shield used: your rating is locked for this race', kind: 'good' }); } }, 900); } });
for (const t of ['st', 'ev', 'left', 'host']) on(t, (m) => { if (G.race && G.online) G.race.onNet(m); });
on('drop', () => { $('queue').classList.add('hidden'); if (G.room) { G.room = null; closeRoom(); if (G.state === 'menu') toast('Connection lost: the room is closed'); } if (G.race && G.online) { G.dropped = true; for (const k of G.race.R.karts) if (k.kind === 'remote') G.race.onNet({ t: 'left', slot: k.slot }); G.race.onNet({ t: 'host' }); hudToast({ text: 'Connection lost. Bots took over', kind: 'bad' }); } });

// ---------- race ----------
const H = {}; // cached HUD values
function startRace(match) {
  A.init(); G.runId++; clearPodium(); $('menu').classList.add('hidden'); $('results').classList.add('hidden'); $('hud').classList.remove('hidden'); $('finishCard').classList.add('hidden'); $('specBar').classList.add('hidden'); $('toasts').innerHTML = '';
  if (G.showKart) { scene.remove(G.showKart); G.showKart = null; }
  if (G.race) G.race.dispose(); A.musicStop();
  const p = P(), def = trackDef(G.trackId); let racers, net = null;
  if (match) { racers = match.slots.map((s) => ({ slot: s.slot, name: s.name, kind: s.kind === 'bot' ? 'bot' : s.slot === match.you ? 'local' : 'remote', equip: s.kind === 'bot' ? botEquip(s.seed) : safeEquip(s.equip), skill: s.kind === 'bot' ? s.skill : 1, seed: s.seed ?? s.slot * 13 })); net = { send, host: match.host }; }
  else if (G.mode === 'trial') racers = [{ slot: 0, name: p.name, kind: 'local', equip: p.equip, skill: 1 }];
  else {
    const d = Math.max(0.08, Math.min(1, p.rr / 1800)), names = [...Pf.BOT_NAMES].sort(() => Math.random() - 0.5);
    racers = Array.from({ length: 7 }, (_, i) => ({ slot: i, name: names[i], kind: 'bot', equip: botEquip(Math.floor(Math.random() * 9999)), skill: 0.93 + 0.08 * d + 0.05 * (1 - i / 6) - 0.01, seed: i * 11 + 2 }));
    racers.push({ slot: 7, name: p.name, kind: 'local', equip: p.equip, skill: 1 });
  }
  G.online = match ? net : null; G.state = 'race'; G.paused = false; G.raceMode = match ? (match.mode === 'room' ? 'room' : 'ranked') : G.mode; G.raceMatch = match; G.seenLm = new Set(); G.lmAt = -9; $('lmCall').classList.remove('show'); G.rated = null; G.raceShield = false; G.dropped = false; $('hudShield').classList.add('hidden');
  for (const k in H) delete H[k];
  G.race = createRace({ scene, camera, groundY: gy, track: G.track, mode: G.raceMode, laps: match ? match.laps : def.laps, racers, net, settings: p.settings, solid: world && world.collide, surface: surfaceAt, fxLevel: level, autopilot: qs.get('auto') != null, traffic: match ? { seed: match.seed || 1, level: match.traffic || 'normal' } : { seed: Number(qs.get('seed')) || (Math.random() * 2 ** 31) | 0, level: p.settings.traffic || 'normal' }, hud: { event: hudEvent }, onDone: finishRace });
  inputState.autoGas = p.settings.autoGas === true; buildMini();
}
function hudToast({ text, kind = 'info' }) { const d = document.createElement('div'); d.className = `toast ${kind}`; d.textContent = text; const box = $('toasts'); box.append(d); while (box.children.length > 3) box.firstChild.remove(); setTimeout(() => d.remove(), 1900); }
function hudEvent(type, data) {
  if (type === 'toast') hudToast(data);
  else if (type === 'count') { const el = $('count'); el.textContent = data || 'GO!'; el.style.color = data ? '#fff' : 'var(--acc)'; el.classList.remove('show'); void el.offsetWidth; el.classList.add('show'); }
  else if (type === 'banner') { const el = $('banner'); el.innerHTML = `${esc(data.text)}<small>${esc(data.sub || '')}</small>`; el.classList.remove('show'); void el.offsetWidth; el.classList.add('show'); }
  else if (type === 'lap') { const me = data.kart === G.race.R.me; if (data.kart.kind !== 'remote') Pf.recordLap(G.trackId, data.kart.name, data.ms, me); if (me) hudToast({ text: `Lap ${data.lap}: ${Pf.fmtTime(data.ms)}`, kind: data.kart.best === data.ms ? 'good' : 'info' }); }
  else if (type === 'finish') { const el = $('finishCard'); el.innerHTML = G.raceMode === 'trial' ? 'FINISH!<small>TIME TRIAL COMPLETE</small>' : `${Pf.ordinal(data.place).toUpperCase()}<small>${data.place === 1 ? 'WINNER!' : data.place <= 3 ? 'PODIUM FINISH' : 'FINISHED'}</small>`; el.style.color = data.place === 1 ? 'var(--acc)' : '#fff'; el.classList.remove('hidden'); }
  else if (type === 'spectate') { $('finishCard').classList.add('hidden'); $('specName').textContent = data.kart.name; $('specBar').classList.remove('hidden'); }
  else if (type === 'finisher') { if (data.kart !== G.race.R.me && data.place <= 3) hudToast({ text: `${data.kart.name} finished ${Pf.ordinal(data.place)}`, kind: 'info' }); }
}
function buildMini() { const c = document.createElement('canvas'); c.width = c.height = 336; const g = c.getContext('2d'); G.miniTf = drawOutline(g, G.track.def, 336, 336, 34, { color: 'rgba(255,255,255,.92)', width: 7, map: world && world.mapCanvas, mapOrigin: world && world.bounds, mapScale: world && world.MS, mapAlpha: 0.35 }); G.miniBg = c; }
const set = (key, val, fn) => { if (H[key] !== val) { H[key] = val; fn(val); } };
function updateHud() {
  const R = G.race.R, me = R.me; if (!me) return;
  landmarkCallout();
  set('pos', `${me.rank}/${R.karts.length}`, () => { const o = Pf.ordinal(me.rank); $('hudPos').innerHTML = R.karts.length > 1 ? `${me.rank}<small>${o.slice(-2)}</small><em>/ ${R.karts.length}</em>` : ''; $('hudPos').classList.remove('bump'); void $('hudPos').offsetWidth; $('hudPos').classList.add('bump'); });
  set('lap', Math.max(1, Math.min(R.laps, me.lapsDone + 1)), (v) => { $('lapTxt').textContent = `LAP ${v}/${R.laps}`; });
  set('time', Math.floor(R.time * 10), () => { $('timeTxt').textContent = Pf.fmtTime(R.time * 1000).slice(0, -2); });
  set('best', me.best, (v) => { $('bestTxt').textContent = v ? `best ${Pf.fmtTime(v)}` : ''; });
  const slot = $('itemSlot');
  const keys = Object.keys(RACE_ITEMS), spin = me.roul > 0, slot2 = $('itemSlot2');
  // second slot: the item waiting behind the first, or the roulette while a second one is on its way
  if (spin && me.item) set('item2', 'r' + Math.floor(R.t * 12), () => { slot2.textContent = RACE_ITEMS[keys[(Math.floor(R.t * 12) + 3) % keys.length]].icon; slot2.className = 'roul'; });
  else set('item2', `${me.item2}:${me.itemN2}:${spin && (me.roulN || 0) > 1}`, () => { slot2.innerHTML = me.item2 ? `${RACE_ITEMS[me.item2].icon}${me.itemN2 > 1 ? `<i>×${me.itemN2}</i>` : ''}` : spin && (me.roulN || 0) > 1 ? '?' : ''; slot2.className = me.item2 ? 'has' : spin && (me.roulN || 0) > 1 ? 'roul' : ''; });
  if (spin && !me.item) { set('item', 'r' + Math.floor(R.t * 12), () => { slot.textContent = RACE_ITEMS[keys[Math.floor(R.t * 12) % keys.length]].icon; slot.className = 'roul'; $('itemName').textContent = ''; }); }
  else set('item', `${me.item}:${me.itemN}`, () => { slot.innerHTML = me.item ? `${RACE_ITEMS[me.item].icon}${me.itemN > 1 ? `<i>×${me.itemN}</i>` : ''}` : ''; slot.className = me.item ? 'has' : ''; $('itemName').textContent = me.item ? RACE_ITEMS[me.item].name : ''; });
  set('spd', Math.round(Math.abs(me.v) * 3.6), (v) => { $('spdTxt').textContent = v; });
  const d = me.drift, db = $('driftBar').firstElementChild; set('drift', d ? Math.round(Math.min(1, d.t / 2.9) * 50) + ':' + d.lvl : (me.boostT > 0 ? 'b' + Math.round(me.boostT * 20) : ''), () => { if (d) { db.style.width = Math.min(100, d.t / 2.9 * 100) + '%'; db.style.background = ['#d8d8d8', '#5ad1ff', '#ffa62e', '#c66bff'][d.lvl]; } else if (me.boostT > 0) { db.style.width = Math.min(100, me.boostT / me.boostMax * 100) + '%'; db.style.background = 'linear-gradient(90deg,#ff5a1f,#ffcf4a)'; } else db.style.width = '0'; });
  { const calm = P().settings.reduceMotion ?? matchMedia('(prefers-reduced-motion: reduce)').matches, lo = level() === 'low', sp = Math.abs(me.v) / 35, off = 1 - (me.offF ?? 1);
    // speed streaks: faint at top speed, strong on a boost; dropped on Low graphics and with reduced motion
    set('lines', calm || lo ? 0 : me.boostT > 0 ? 9 : Math.max(me.slipT > 0.4 ? 3 : 0, Math.min(6, Math.round(Math.max(0, sp - 0.8) * 22))), (v) => { $('lines').style.opacity = v * 0.05; });
    set('offvig', Math.round(Math.min(1, off * 2.2) * 10), (v) => { $('offvig').style.opacity = v / 10; }); }
  set('vig', me.slowT > 0 || R.stormT > 0 ? 1 : 0, (v) => { $('vig').style.opacity = v; setSky(TRACK_SKY[G.trackId] || 'day', v); });
  $('flash').style.opacity = R.flash > 0 ? R.flash * 0.8 : 0;
  set('wrong', R.wrongWay, (v) => $('wrong').classList.toggle('hidden', !v)); set('warn', R.warn > 0, (v) => $('warn').classList.toggle('hidden', !v));
  set('stand', R.order.map((k) => k.slot).join(), () => { $('standings').innerHTML = R.karts.length > 1 ? R.order.slice(0, 8).map((k, i) => `<div class="${k === me ? 'me' : k.kind === 'remote' ? 'hu' : ''}"><span>${i + 1}</span>${esc(k.name)}</div>`).join('') : ''; });
  // minimap
  const c = $('mini'), g = c.getContext('2d'); g.clearRect(0, 0, 336, 336); if (G.miniBg) g.drawImage(G.miniBg, 0, 0);
  for (const k of [...R.karts].sort((a, b) => (a === me) - (b === me))) { const [u, v] = G.miniTf(k.x, k.z); g.beginPath(); g.arc(u, v, k === me ? 11 : 7.5, 0, 7); g.fillStyle = k === me ? '#ffc23d' : k.kind === 'remote' ? '#6fd6ff' : BY_ID[k.equip.kart].a; g.fill(); g.lineWidth = 3; g.strokeStyle = k === me ? '#fff' : 'rgba(10,14,20,.9)'; g.stroke(); }
}
function setPaused(v) { if (G.state !== 'race' || !G.race || G.race.R.phase === 'finish') return; if (v) $('pause').querySelectorAll('[data-vol]').forEach((el) => { el.value = P().settings[el.dataset.vol]; }); G.paused = v && !G.online; $('pause').classList.toggle('hidden', !v); $('pauseHint').textContent = G.online && G.raceMode === 'room' ? 'Room races keep running while this is open. Quitting takes you back to the room.' : G.online ? `Ranked races keep running while this is open. ${G.raceShield ? 'Your Rank Shield is already spent; quitting will not change your rating.' : 'Quitting counts as last place.'}` : ''; $('restartBtn').classList.toggle('hidden', !!G.online); A.ui(v ? 'open' : 'close'); if (v) A.engineStop(); else if (G.race.R.phase !== 'grid') A.engineStart(); }
function quitRace() {
  $('pause').classList.add('hidden'); const R = G.race.R;
  if (G.raceMode === 'ranked' && R.phase !== 'finish') { finishRace(G.race.result(true)); return; }
  if (G.online) send({ t: 'leave' }); toMenu();
}
function toMenu() {
  G.runId++; if (G.race) { G.race.dispose(); G.race = null; } if (G.online) { send({ t: 'leave' }); G.online = null; } clearPodium(); A.engineStop();
  G.state = 'menu'; G.paused = false; $('hud').classList.add('hidden'); $('results').classList.add('hidden'); $('pause').classList.add('hidden'); $('menu').classList.remove('hidden');
  setSky(TRACK_SKY[G.trackId] || 'day'); placeShowKart(); camera.fov = 58; camera.updateProjectionMatrix(); A.musicPlay('menu'); render(); if (G.room) renderRoom();
}

// ---------- results ----------
function clearPodium() { if (G.podium) { scene.remove(G.podium.group); G.podium.fx.dispose(); G.podium = null; } }
function buildPodium(rows) {
  clearPodium(); const tr = G.track, c = tr.at(24, 0, {}), group = new THREE.Group(); c.y = gy(c.x, c.z); group.position.set(c.x, c.y, c.z); group.rotation.y = c.h + Math.PI; scene.add(group);
  const karts = [], mat = (col) => new THREE.MeshLambertMaterial({ color: col });
  [[0, 1.5, '#ffcf4a'], [-3.4, 1.0, '#cfd6de'], [3.4, 0.7, '#d08a4a']].forEach(([x, h, col], i) => { const r = rows[i]; if (!r) return; const b = new THREE.Mesh(new THREE.BoxGeometry(3.1, h, 3.4), mat(col)); b.position.set(x, h / 2, 0); group.add(b); const k = buildKart(r.equip, r.slot * 7 + 1); k.position.set(x, h, 0); k.userData.shadow.visible = false; group.add(k); karts.push({ k, y: h, ph: i * 1.3 }); });
  const mine = rows.find((r) => r.me); if (mine && mine.place > 3) { const k = buildKart(mine.equip, 3); k.position.set(7.2, 0, 1.5); k.rotation.y = -0.5; group.add(k); karts.push({ k, y: 0, ph: 2, sad: true }); }
  G.podium = { group, karts, fx: makeParticles(scene, 500), at: c, t: 0 };
}
function stepPodium(dt) {
  const p = G.podium; p.t += dt;
  for (const o of p.karts) { o.k.position.y = o.y + (o.sad ? 0 : Math.abs(Math.sin(p.t * 3 + o.ph)) * 0.35); animateKart(o.k, dt, o.sad ? 0 : 6, Math.sin(p.t * 2 + o.ph) * 0.5, p.t); }
  if (Math.random() < 0.25) { const a = p.at; p.fx.burst(a.x + (Math.random() - 0.5) * 14, 6 + Math.random() * 3, a.z + (Math.random() - 0.5) * 14, 10, ['#ff4d6d', '#ffcf4a', '#39d9ff', '#7dff9a', '#b678ff'], 4, 0.6, 2.4, 5); }
  p.fx.update(dt);
  const a = p.at, ang = a.h + Math.sin(p.t * 0.25) * 0.35, d = innerWidth < 1000 ? 16 : 12.5; camera.position.set(a.x + Math.sin(ang) * d, (a.y || 0) + 3.8, a.z + Math.cos(ang) * d); camera.lookAt(a.x, (a.y || 0) + (innerWidth < 700 ? -2.6 : innerWidth < 1000 ? -0.6 : 0.9), a.z); if (camera.fov !== 50) { camera.fov = 50; camera.updateProjectionMatrix(); }
}
// spectating after the flag: arrows / A D switch kart, Enter or the button goes to the results
$('specBar').addEventListener('click', (e) => { const b = e.target.closest('[data-spec]'); if (!b || !G.race) return; if (b.dataset.spec === 'end') G.race.endNow(); else G.race.spectate(Number(b.dataset.spec)); });
addEventListener('keydown', (e) => { if (G.state !== 'race' || !G.race || !G.race.R.spec || e.repeat) return; if (e.code === 'ArrowRight' || e.code === 'KeyD') G.race.spectate(1); else if (e.code === 'ArrowLeft' || e.code === 'KeyA') G.race.spectate(-1); else if (e.code === 'Enter' || e.code === 'Space') G.race.endNow(); });
async function finishRace(res) {
  $('specBar').classList.add('hidden');
  const run = ++G.runId, mode = G.raceMode, online = mode === 'ranked', p = P(), before = { rr: p.rr, level: p.level, xp: p.xp, coins: p.coins, tier: Pf.passTier() };
  // the server decides the rating change: tell it we are done, then give its verdict a moment to arrive
  if (G.online) { send({ t: 'leave' }); G.online = null; }
  if (online) { G.state = 'wait'; $('hud').classList.add('hidden'); A.engineStop(); for (let i = 0; i < 30 && !G.rated && !G.dropped && run === G.runId; i++) await sleep(50); if (run !== G.runId) return; }
  const out = Pf.applyRace({ mode, track: G.trackId, place: res.place, n: res.n, finished: res.finished, bestLap: res.bestLap, fastest: res.fastest, stats: res.stats, online, rated: G.rated, shielded: G.raceShield });
  if (G.rated && G.rated.shields != null) Pf.syncRank({ shields: G.rated.shields });
  if (res.bestLap) { Pf.recordLap(G.trackId, p.name, res.bestLap, true); Pf.save(); send({ t: 'lap', track: G.trackId, ms: res.bestLap }); }
  hello();
  if (G.race) { G.race.dispose(); G.race = null; }
  G.state = 'results'; $('hud').classList.add('hidden'); $('results').classList.remove('hidden'); setSky(TRACK_SKY[G.trackId] || 'day'); buildPodium(res.rows); A.musicPlay('menu'); A.sfx('confetti');
  $('resTitle').innerHTML = mode === 'trial' ? `TIME TRIAL <span style="color:var(--acc)">${Pf.fmtTime(res.ms)}</span>` : res.rows.find((r) => r.me).dnf ? 'DID NOT FINISH' : `YOU FINISHED <span style="color:var(--acc)">${Pf.ordinal(res.place).toUpperCase()}</span>`;
  $('resLeft').innerHTML = `<h3 style="margin:0 0 8px;font-size:12px;letter-spacing:.14em;color:var(--dim)">${esc(G.track.def.name.toUpperCase())}</h3>${res.rows.map((r) => `<div class="rrow ${r.me ? 'me' : ''}"><b>${r.place}</b><span style="${r.kind === 'remote' ? 'color:#9fe3ff' : ''}">${esc(r.name)}</span><i>${r.dnf ? 'DNF' : r.ms ? Pf.fmtTime(r.ms) : '~' + Pf.fmtTime(r.est).slice(0, -4)}</i></div>`).join('')}${res.fastestRow ? `<div class="hint">Fastest lap: ${esc(res.fastestRow.name)} · ${Pf.fmtTime(res.fastestRow.ms)}</div>` : ''}${res.lapTimes.length ? `<div class="hint">Your laps: ${res.lapTimes.map((t) => Pf.fmtTime(t)).join(' · ')}</div>` : ''}`;
  const right = $('resRight'); right.innerHTML = `<div id="xpLines"></div><div class="rw"><span class="lvl" id="rLvl" style="font-size:14px;padding:4px 9px">LV ${before.level}</span><div class="g"><div style="display:flex;justify-content:space-between;font-weight:800;font-size:13px"><span>XP</span><span id="rXp">+0</span></div><div class="bar"><i id="rXpBar" style="width:${before.xp / Pf.levelNeed(before.level) * 100}%"></i></div></div></div><div class="rw"><i class="coin" style="width:30px;height:30px"></i><div class="g"><b>Sprockets</b></div><span class="delta up" id="rCoins">+0</span></div><div id="rRank"></div><div id="rExtra"></div><div style="display:flex;gap:8px;margin-top:12px"><button class="btn pri" style="flex:1" id="resAgain" data-snd="confirm">${online ? 'Queue ranked again' : mode === 'room' ? 'Back to room' : 'Race again'}</button><button class="btn" id="resMenu" data-snd="back">Menu</button></div>`;
  $('resAgain').onclick = () => { if (online) { toMenu(); queueUp(); } else if (mode === 'room') { toMenu(); if (!G.room) toast('The room has closed'); } else { G.mode = mode; startRace(null); } }; $('resMenu').onclick = toMenu;
  const alive = () => run === G.runId; await sleep(500);
  // XP lines tick in one by one
  let total = 0; for (const [i, l] of out.xp.entries()) { if (!alive()) return; total += l.n; $('xpLines').insertAdjacentHTML('beforeend', `<div class="xl"><span>${esc(l.label)}</span><b>+${l.n}</b></div>`); $('rXp').textContent = `+${total}`; A.ui('tick', i * 3); await sleep(190); }
  // XP bar, with level-ups
  let lvl = before.level, xp = before.xp, left = out.xpTotal; const bar = $('rXpBar');
  while (alive() && left > 0) { const need = Pf.levelNeed(lvl), take = Math.min(left, need - xp); xp += take; left -= take; bar.style.width = xp / need * 100 + '%'; await sleep(650); if (xp >= need) { lvl++; xp = 0; bar.style.transition = 'none'; bar.style.width = '0'; void bar.offsetWidth; bar.style.transition = ''; $('rLvl').textContent = `LV ${lvl}`; A.ui('levelup'); const lu = out.levelUps.find((x) => x.level === lvl); $('rExtra').insertAdjacentHTML('beforeend', `<span class="pill" style="background:rgba(57,217,200,.16);color:var(--acc2)">Level ${lvl}: ${lu ? lu.rewards.map(Pf.describeReward).join(', ') : ''}</span>`); await sleep(700); } }
  if (!alive()) return;
  for (let i = 1; i <= 12; i++) { $('rCoins').textContent = `+${Math.round(out.coins * i / 12)}`; if (i % 3 === 0) A.ui('coin'); await sleep(40); }
  if (!alive()) return;
  if (out.rr) {
    const box = $('rRank');
    if (out.shieldUsed) { const a = Pf.rankOf(out.rr.after); box.innerHTML = `<div class="rw shielded">${shieldIcon(46)}<div class="g"><b style="color:var(--acc2)">Shielded: rating unchanged</b><div class="bar" style="margin-top:6px"><i style="width:${a.top ? 100 : a.into}%"></i></div><small style="color:var(--dim)">${a.name} · ${a.into} RR · Rank Shield used, ${P().shields} left</small></div><span class="delta" style="color:var(--acc2)">±0</span></div>`; A.ui('shieldUse'); await sleep(600); }
    else {
      const a = Pf.rankOf(out.rr.before), b = Pf.rankOf(out.rr.after), d = out.rr.delta;
      box.innerHTML = `<div class="rw"><span id="rBadge">${Pf.rankBadge(out.rr.before, 52)}</span><div class="g"><b id="rName" style="color:${a.color}">${a.name}</b><div class="bar" style="margin-top:6px"><i id="rBar" style="width:${a.top ? 100 : a.into}%"></i></div><small style="color:var(--dim)" id="rInto">${a.into} RR</small></div><span class="delta ${d >= 0 ? 'up' : 'down'}">${(d >= 0 ? '+' : '') + d}</span></div>`;
      await sleep(500); if (!alive()) return;
      const changed = a.idx !== b.idx;
      if (changed) { $('rBar').style.width = d >= 0 ? '100%' : '0%'; await sleep(550); if (!alive()) return; $('rBadge').innerHTML = Pf.rankBadge(out.rr.after, 52); $('rBadge').firstElementChild.style.animation = 'pop .5s cubic-bezier(.2,1.6,.4,1)'; $('rName').textContent = (d > 0 ? 'Promoted: ' : 'Demoted: ') + b.name; $('rName').style.color = b.color; A.ui(d >= 0 ? 'rankup' : 'rankdown'); const br = $('rBar'); br.style.transition = 'none'; br.style.width = d >= 0 ? '0%' : '100%'; void br.offsetWidth; br.style.transition = ''; }
      $('rBar').style.width = (b.top ? 100 : b.into) + '%'; $('rInto').textContent = `${b.into} RR${out.protected ? ' · promotion protection held your division' : ''}${out.local ? ' · connection lost, confirmed when you reconnect' : ''}`; if (!changed) A.ui(d >= 0 ? 'confirm' : 'back');
      await sleep(500);
    }
  }
  if (!alive()) return;
  const ex = $('rExtra'); if (out.newBest) ex.insertAdjacentHTML('beforeend', `<span class="pill">New best lap ${Pf.fmtTime(res.bestLap)}</span>`);
  for (const m of out.missions) { ex.insertAdjacentHTML('beforeend', `<span class="pill">Mission ready: ${esc(m)}</span>`); A.ui('mission'); await sleep(350); }
  const tier = Pf.passTier(); if (tier > before.tier) { ex.insertAdjacentHTML('beforeend', `<span class="pill" style="background:rgba(255,194,61,.16);color:var(--acc)">Season pass tier ${tier} unlocked</span>`); A.ui('claim'); }
  for (const l of out.levelUps) for (const r of l.rewards) if (r.t === 'item' && alive()) await revealItem(BY_ID[r.id], `Level ${l.level} reward`);
}

// ---------- loop ----------
function tick(now) { requestAnimationFrame(tick); const dt = Math.min(0.05, (now - (G.last ?? now)) / 1000); G.last = now; watchFps(dt); step(dt); }
function step(dt) {
  G.t += dt;
  const inp = readInput(dt);
  if (inp.pause && G.state === 'race') setPaused($('pause').classList.contains('hidden'));
  if (G.state === 'race' && G.race) { if (!G.paused) { G.race.update(dt, inp); if (G.race) updateHud(); } }
  else if (G.state === 'results' && G.podium) stepPodium(dt);
  else if (G.state === 'menu' && G.showKart) {
    const k = G.showKart, p = G.showAt, close = G.tab === 'locker' || G.tab === 'shop' || !$('reveal').classList.contains('hidden'), narrow = innerWidth < 820;
    animateKart(k, dt, 0, Math.sin(G.t * 0.8) * 0.4, G.t);
    const a = p.h + Math.PI + 0.75 + Math.sin(G.t * 0.22) * 0.5 + (close ? G.t * 0.25 : 0), d = close ? 6.2 : 10.5, side = narrow ? 0 : d * 0.554 * camera.aspect * Math.min(0.8, 632 / innerWidth); // slide the kart into the space right of the panel
    const tx = p.x + Math.sin(a) * d, tz = p.z + Math.cos(a) * d; camera.position.lerp(new THREE.Vector3(tx, Math.max(p.y + (close ? 2.2 : 3.6), gy(tx, tz) + 1.2), tz), Math.min(1, dt * 3));
    const lx = p.x - Math.sin(a + Math.PI / 2) * side, lz = p.z - Math.cos(a + Math.PI / 2) * side; camera.lookAt(lx, p.y + (narrow ? 2.6 : 1.0), lz); if (G.track) G.track.update(dt, G.t);
  }
  if (++cullN >= 10) { cullN = 0; cullWorld(); }
  sky.position.copy(camera.position); mountains.position.set(camera.position.x, 0, camera.position.z); renderer.render(scene, camera);
}

// ---------- boot ----------
async function boot() {
  const say = async (t, pct) => { $('bootMsg').textContent = t; $('bootBar').style.width = pct + '%'; await frame(); await frame(); };
  Pf.load(); if (matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch'); addEventListener('touchstart', () => { if (!document.body.classList.contains('touch')) { document.body.classList.add('touch'); inputState.isTouch = true; applySettings(); } }, { passive: true });
  inputState.isTouch = document.body.classList.contains('touch'); applySettings(); initInput(document);
  await say('Unrolling the campus map…', 20);
  const [D, T] = await Promise.all([fetch('data/campus.json').then((r) => r.json()), fetch('kart/tracks.json').then((r) => r.json())]); G.tracks = T.tracks;
  await say('Pouring concrete, planting firs…', 55);
  try { const W = await import('../src/world.js?v=c712557722'); const course = makeCorridor(G.tracks); let cut = 0; world = W.buildWorld(D, scene, { terrain: true, skipBarrier: (ax, az, bx, bz) => course.segment(ax, az, bx, bz) && ++cut > 0 }); G.barrierCuts = cut; } // fences, walls, railings and hedges that reach into any circuit are left out
  catch (e) { console.warn('Campus world failed to build; racing on a bare ground plane.', e); const g = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000), new THREE.MeshLambertMaterial({ color: '#7b9a60' })); g.rotation.x = -Math.PI / 2; g.position.y = -0.05; scene.add(g); }
  buildSurface(); findLandmarks();
  await say('Painting kerbs, stacking barriers…', 85);
  setSky('day'); setTrack(qs.get('track') && trackDef(qs.get('track')).id === qs.get('track') ? qs.get('track') : 'flagpole');
  const p0 = G.track.at(G.track.L - 12, 0, {}); camera.position.set(p0.x + 30, gy(p0.x, p0.z) + 20, p0.z + 30);
  await say('Ready.', 100); $('bootBarWrap').classList.add('hidden'); $('startBtn').classList.remove('hidden'); requestAnimationFrame(tick);
  const start = () => { A.init(); $('boot').style.opacity = 0; setTimeout(() => $('boot').classList.add('hidden'), 500); hello(); connect(); toMenu(); if (qs.get('auto') != null && qs.get('go') != null) startRace(null); playLink(); };
  $('startBtn').onclick = start; if (qs.get('skip') != null || PLAY) start();
  window.__kart = { world, renderer, quality: () => ({ setting: quality, level: level(), ...Q(), fog: scene.fog.density, pr: renderer.getPixelRatio() }), G, Pf, A, Net, startRace, toMenu, go, step, camera, sim: (n, dt = 1 / 30) => { for (let i = 0; i < n && G.race; i++) G.race.update(dt, inputState); if (G.race) updateHud(); } };
}

// links from the shared start screen: kart.html?play=solo | queue | host | join&code=ABCD
const PLAY = ['solo', 'queue', 'host', 'join'].includes(qs.get('play')) ? qs.get('play') : null;
async function playLink() {
  if (!PLAY) return; history.replaceState(null, '', location.pathname); // a reload should land on the menu, not start again
  if (PLAY === 'solo') { G.mode = 'practice'; startRace(null); return; }
  for (let i = 0; i < 50 && Net.state !== 'online' && !Net.off; i++) await sleep(100);
  if (G.state !== 'menu') return; if (Net.state !== 'online') return roomError('offline');
  await sleep(150); // let the hello land first
  if (PLAY === 'queue') queueUp(); else if (PLAY === 'host') createRoom(); else joinRoom(qs.get('code'));
}
// carousel input: arrow keys and swipes step whichever carousel is in front
addEventListener('keydown', (e) => {
  if (G.state !== 'menu' || e.repeat || (e.target && e.target.matches && e.target.matches('input, textarea, select'))) return; const d = e.code === 'ArrowRight' ? 1 : e.code === 'ArrowLeft' ? -1 : 0; if (!d) return;
  if (!$('room').classList.contains('hidden')) { const c = $('roomBox').querySelector('.car:not(.ro)'); if (c) { e.preventDefault(); stepCircuit('roomTrack', c.dataset.cur, d); } return; }
  if (G.tab !== 'play' || !$('queue').classList.contains('hidden') || !$('reveal').classList.contains('hidden')) return; const c = $('panel').querySelector('.car:not(.ro)'); if (c) { e.preventDefault(); stepCircuit('track', c.dataset.cur, d); }
});
{ let sw = null;
  document.addEventListener('pointerdown', (e) => { const c = e.target.closest && e.target.closest('.car:not(.ro)'); sw = c && !e.target.closest('button') ? { c, x: e.clientX, y: e.clientY } : null; });
  document.addEventListener('pointerup', (e) => { if (!sw) return; const dx = e.clientX - sw.x, dy = e.clientY - sw.y, c = sw.c; sw = null; if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.3) stepCircuit(c.dataset.car, c.dataset.cur, dx < 0 ? 1 : -1); });
  document.addEventListener('pointercancel', () => { sw = null; }); }
// ---------- global UI wiring ----------
let hoverEl = null;
document.addEventListener('pointerover', (e) => { const b = e.target.closest && e.target.closest('button, .tier.ready, #card'); if (b !== hoverEl) { hoverEl = b; if (b && !b.disabled && e.pointerType === 'mouse') A.ui('hover'); } const pv = e.target.closest && e.target.closest('[data-prev]'); if (G.state === 'menu' && G.tab === 'locker' && $('reveal').classList.contains('hidden')) { const id = pv ? pv.dataset.prev : null; if (id !== (G.preview && G.preview._id || null)) { const it = id && BY_ID[id]; if (it && it.slot !== 'horn') { G.preview = { ...P().equip, [it.slot]: id, _id: id }; placeShowKart(G.preview); } else if (G.preview) { G.preview = null; placeShowKart(); } } } });
document.addEventListener('click', (e) => { const b = e.target.closest('button, [data-act], [data-snd]'); if (!b || b.disabled) return; A.init(); const s = b.dataset.snd; if (s !== 'none') A.ui(s || 'click'); const act = b.dataset.act; if (b.dataset.tab) go(b.dataset.tab); else if (act && ACT[act]) ACT[act](b.dataset.id, b); });
$('card').addEventListener('click', () => go('ranks'));
$('gearBtn').onclick = () => go('settings');
$('pause').addEventListener('input', (e) => { const k = e.target.dataset.vol; if (k) { P().settings[k] = +e.target.value; A.setVolume(P().settings); if (k !== 'music') A.ui('slider'); Pf.save(); } });
$('panel').addEventListener('input', (e) => { const k = e.target.dataset.vol; if (k) { P().settings[k] = +e.target.value; A.setVolume(P().settings); A.ui('slider'); Pf.save(); } });
$('panel').addEventListener('change', (e) => { if (e.target.id === 'nameIn') { const v = e.target.value.replace(/[^\p{L}\p{N} _.\-']/gu, '').trim().slice(0, 14); if (v) { P().name = v; Pf.save(); hello(); A.ui('confirm'); renderTop(); } } });
$('pauseBtn').onclick = () => setPaused(true); $('resumeBtn').onclick = () => setPaused(false); $('quitBtn').onclick = quitRace; $('restartBtn').onclick = () => { $('pause').classList.add('hidden'); startRace(null); };
$('qCancel').onclick = () => { send({ t: 'unqueue' }); $('queue').classList.add('hidden'); };
$('reveal').addEventListener('click', (e) => { if (e.target === $('reveal')) { A.ui('close'); closeCard(); } });
document.addEventListener('visibilitychange', () => { if (document.hidden && G.state === 'race' && !G.online && G.race && G.race.R.phase === 'race') setPaused(true); });
boot().catch((e) => { console.error(e); $('bootMsg').textContent = 'Could not start: ' + e.message; });
