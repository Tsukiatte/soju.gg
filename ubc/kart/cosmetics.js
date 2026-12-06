// Cosmetic catalogue and the procedural kart / driver / hat models. Everything is original and built from primitives.
import * as THREE from '../vendor/three.module.min.js';

export const RARITY = {
  common: { name: 'Common', color: '#9fb0c2', price: 300, weight: 60 },
  rare: { name: 'Rare', color: '#4aa8ff', price: 750, weight: 27 },
  epic: { name: 'Epic', color: '#b678ff', price: 1500, weight: 10 },
  legendary: { name: 'Legendary', color: '#ffb534', price: 2800, weight: 3 },
};
export const SLOTS = { kart: 'Paint', hat: 'Headwear', trail: 'Trail', horn: 'Horn' };

// src: 'start' = owned from the beginning, 'shop' = buyable + in caches, 'pass' / 'level' = reward only
const K = (id, name, rarity, a, b, pattern, extra = {}) => ({ id, slot: 'kart', name, rarity, a, b, pattern, src: 'shop', ...extra });
const H = (id, name, rarity, extra = {}) => ({ id, slot: 'hat', name, rarity, src: 'shop', ...extra });
const T = (id, name, rarity, cols, extra = {}) => ({ id, slot: 'trail', name, rarity, cols, src: 'shop', ...extra });
const O = (id, name, rarity, extra = {}) => ({ id, slot: 'horn', name, rarity, src: 'shop', ...extra });

export const ITEMS = [
  K('k_stock', 'Shop Class Red', 'common', '#d8433a', '#f4efe6', 'solid', { src: 'start' }),
  K('k_slate', 'Wet Pavement', 'common', '#55606c', '#d7dde3', 'stripe'),
  K('k_moss', 'Pacific Spirit', 'common', '#3f7d4f', '#e9e2c8', 'stripe'),
  K('k_sand', 'Low Tide', 'common', '#d9c08a', '#3c6f86', 'two'),
  K('k_blue', 'Varsity Blue', 'rare', '#1c3f8f', '#f2c230', 'stripe'),
  K('k_cherry', 'Cherry Blossom', 'rare', '#f3a6c0', '#fff4f7', 'dots'),
  K('k_taxi', 'Night Bus', 'rare', '#f2b61f', '#1d1d22', 'checker'),
  K('k_mint', 'Mint Condition', 'rare', '#7fe0c2', '#22313a', 'two'),
  K('k_sunset', 'Wreck Beach Sunset', 'epic', '#ff7a3d', '#7a2e8e', 'fade'),
  K('k_glacier', 'Glacier Melt', 'epic', '#9fe6ff', '#2b6fd6', 'fade'),
  K('k_hazard', 'Construction Season', 'epic', '#ffb400', '#141414', 'hazard'),
  K('k_aurora', 'Aurora', 'legendary', '#35f0b0', '#7a4dff', 'fade', { glow: '#3dffc0' }),
  K('k_gold', 'Convocation Gold', 'legendary', '#f5c542', '#fff3c2', 'solid', { glow: '#ffd766', metal: true }),
  K('k_rain', 'First Rain', 'epic', '#3a5a78', '#b9e3ff', 'dots', { src: 'pass' }),
  K('k_storm', 'Stormcrown', 'legendary', '#20253a', '#8ad0ff', 'hazard', { src: 'pass', glow: '#7cc8ff' }),
  K('k_dean', 'Dean’s List', 'rare', '#f4efe6', '#1c3f8f', 'two', { src: 'level' }),

  H('h_none', 'No Hat', 'common', { src: 'start' }),
  H('h_cap', 'Ball Cap', 'common'),
  H('h_toque', 'Toque', 'common'),
  H('h_cone', 'Traffic Cone', 'rare'),
  H('h_grad', 'Mortarboard', 'rare'),
  H('h_prop', 'Propeller Beanie', 'rare'),
  H('h_brolly', 'Tiny Umbrella', 'epic'),
  H('h_horns', 'Trailhead Antlers', 'epic'),
  H('h_crown', 'Lap Crown', 'legendary'),
  H('h_halo', 'Clean Racer Halo', 'legendary'),
  H('h_duck', 'Pond Duck', 'epic', { src: 'pass' }),
  H('h_cloud', 'Personal Raincloud', 'legendary', { src: 'pass' }),
  H('h_leaf', 'Maple Sprig', 'rare', { src: 'level' }),

  T('t_none', 'No Trail', 'common', [], { src: 'start' }),
  T('t_dust', 'Gravel Dust', 'common', ['#cdbf9f', '#a79a7c']),
  T('t_bubble', 'Bubble Tea', 'rare', ['#f7e3c4', '#5a3a28', '#ffffff']),
  T('t_leaf', 'Autumn Leaves', 'rare', ['#e2574c', '#f2a03d', '#f2d03d']),
  T('t_petal', 'Petal Storm', 'epic', ['#ffc2d8', '#ff8fb6', '#ffffff']),
  T('t_ember', 'Hot Laps', 'epic', ['#ff5a1f', '#ffb21f', '#ffe9a0']),
  T('t_rainbow', 'After the Rain', 'legendary', ['#ff4d4d', '#ffb52e', '#ffe94d', '#4dd964', '#4da6ff', '#b678ff']),
  T('t_spark', 'Static', 'legendary', ['#8ad0ff', '#ffffff', '#c9a6ff'], { src: 'pass' }),
  T('t_pixel', 'Eight Bit', 'rare', ['#35f0b0', '#1c3f8f', '#ffffff'], { src: 'pass' }),

  O('o_beep', 'Polite Beep', 'common', { src: 'start' }),
  O('o_bell', 'Bike Bell', 'common'),
  O('o_duck', 'Rubber Duck', 'rare'),
  O('o_air', 'Air Horn', 'rare'),
  O('o_ferry', 'Ferry Horn', 'epic'),
  O('o_laser', 'Pew Pew', 'epic'),
  O('o_tune', 'Victory Lap', 'legendary'),
  O('o_slide', 'Slide Whistle', 'rare', { src: 'pass' }),
  O('o_choir', 'Tiny Choir', 'legendary', { src: 'pass' }),
];
export const BY_ID = Object.fromEntries(ITEMS.map((i) => [i.id, i]));
export const DEFAULT_EQUIP = { kart: 'k_stock', hat: 'h_none', trail: 't_none', horn: 'o_beep' };
export const priceOf = (it) => RARITY[it.rarity].price;

// ---------- paint ----------
const paintCache = new Map();
function paintTex(it) {
  if (paintCache.has(it.id)) return paintCache.get(it.id);
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  g.fillStyle = it.a; g.fillRect(0, 0, 64, 64); g.fillStyle = it.b;
  if (it.pattern === 'stripe') { g.fillRect(26, 0, 12, 64); }
  else if (it.pattern === 'two') { g.fillRect(0, 36, 64, 28); }
  else if (it.pattern === 'checker') { for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) if ((x + y) & 1) g.fillRect(x * 16, y * 16, 16, 16); }
  else if (it.pattern === 'dots') { for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { g.beginPath(); g.arc(x * 16 + 8 + (y & 1) * 8, y * 16 + 8, 3.4, 0, 7); g.fill(); } }
  else if (it.pattern === 'hazard') { g.save(); g.translate(32, 32); g.rotate(-0.7); for (let x = -64; x < 64; x += 20) g.fillRect(x, -64, 9, 128); g.restore(); }
  else if (it.pattern === 'fade') { const gr = g.createLinearGradient(0, 0, 64, 64); gr.addColorStop(0, it.a); gr.addColorStop(1, it.b); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  paintCache.set(it.id, t); return t;
}
export function swatchCss(it) {
  if (it.slot !== 'kart') return '';
  if (it.pattern === 'fade') return `linear-gradient(135deg, ${it.a}, ${it.b})`;
  if (it.pattern === 'solid') return it.a;
  return `linear-gradient(135deg, ${it.a} 0 58%, ${it.b} 58% 100%)`;
}

const lam = (color, o = {}) => new THREE.MeshLambertMaterial({ color, ...o });
const box = (w, h, d, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); return m; };
const SKIN = ['#f1c9a5', '#e0ac69', '#c68642', '#8d5524', '#ffdbac', '#a9714b'];

// ---------- hats (origin = crown of the head) ----------
export function buildHat(id) {
  const g = new THREE.Group();
  const add = (m) => { g.add(m); return m; };
  if (id === 'h_cap') { add(new THREE.Mesh(new THREE.SphereGeometry(0.3, 14, 8, 0, 7, 0, 1.6), lam('#1c3f8f'))).position.y = -0.1; add(box(0.34, 0.03, 0.3, lam('#f2c230'), 0, -0.06, 0.34)); }
  else if (id === 'h_toque') { add(new THREE.Mesh(new THREE.SphereGeometry(0.31, 14, 8, 0, 7, 0, 1.7), lam('#c8281e'))).position.y = -0.1; add(new THREE.Mesh(new THREE.TorusGeometry(0.29, 0.06, 6, 16), lam('#f4efe6'))).rotation.x = Math.PI / 2; g.children.at(-1).position.y = -0.1; add(new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), lam('#f4efe6'))).position.y = 0.24; }
  else if (id === 'h_cone') { add(new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.6, 12), lam('#ff6a13'))).position.y = 0.28; add(new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.18, 0.1, 12), lam('#ffffff'))).position.y = 0.22; add(box(0.52, 0.04, 0.52, lam('#ff6a13'), 0, 0, 0)); }
  else if (id === 'h_grad') { add(new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.27, 0.16, 12), lam('#15161a'))).position.y = 0.02; add(box(0.62, 0.03, 0.62, lam('#15161a'), 0, 0.12, 0)).rotation.y = 0.4; add(box(0.03, 0.26, 0.03, lam('#f2c230'), 0.26, 0.0, 0.1)); }
  else if (id === 'h_prop') { add(new THREE.Mesh(new THREE.SphereGeometry(0.3, 14, 8, 0, 7, 0, 1.6), lam('#35b56a'))).position.y = -0.1; add(box(0.03, 0.14, 0.03, lam('#333'), 0, 0.24, 0)); const p = add(new THREE.Group()); p.position.y = 0.32; p.add(box(0.5, 0.02, 0.08, lam('#e2574c')), box(0.08, 0.02, 0.5, lam('#f2c230'))); g.userData.spin = p; }
  else if (id === 'h_brolly') { add(box(0.025, 0.5, 0.025, lam('#4a3a2a'), 0, 0.25, 0)); const u = add(new THREE.Mesh(new THREE.ConeGeometry(0.46, 0.2, 8, 1, true), lam('#e2574c', { side: THREE.DoubleSide, flatShading: true }))); u.position.y = 0.52; }
  else if (id === 'h_horns') { for (const s of [-1, 1]) { const a = add(new THREE.Group()); a.position.set(0.17 * s, 0, 0); a.rotation.z = -0.5 * s; a.add(box(0.05, 0.4, 0.05, lam('#8a6a45'), 0, 0.2, 0), box(0.05, 0.2, 0.05, lam('#8a6a45'), 0.08 * s, 0.3, 0), box(0.05, 0.16, 0.05, lam('#8a6a45'), -0.07 * s, 0.22, 0)); a.children[1].rotation.z = -0.7 * s; a.children[2].rotation.z = 0.7 * s; } }
  else if (id === 'h_crown') { const m = lam('#f5c542', { emissive: '#7a5a00' }); add(new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.14, 12, 1, true), m)).position.y = 0.04; for (let i = 0; i < 6; i++) { const s = add(new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.16, 4), m)); s.position.set(Math.sin(i * 1.047) * 0.25, 0.18, Math.cos(i * 1.047) * 0.25); } add(new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), lam('#e2574c', { emissive: '#801010' }))).position.set(0, 0.06, 0.26); }
  else if (id === 'h_halo') { const h = add(new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.035, 8, 24), new THREE.MeshBasicMaterial({ color: '#fff3a8' }))); h.rotation.x = Math.PI / 2; h.position.y = 0.28; g.userData.bob = h; }
  else if (id === 'h_duck') { const y = lam('#ffd83d'); add(new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), y)).position.y = 0.14; add(new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), y)).position.set(0, 0.34, 0.12); add(new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.12, 6), lam('#ff8a1f'))).position.set(0, 0.33, 0.26); g.children.at(-1).rotation.x = Math.PI / 2; }
  else if (id === 'h_cloud') { const c = lam('#e9eef5'); const cl = add(new THREE.Group()); cl.position.y = 0.55; for (const [x, y, z, r] of [[0, 0, 0, 0.2], [0.2, -0.02, 0, 0.15], [-0.2, -0.02, 0.02, 0.16], [0.05, 0.1, 0, 0.15]]) { const s = new THREE.Mesh(new THREE.SphereGeometry(r, 8, 6), c); s.position.set(x, y, z); cl.add(s); } for (let i = 0; i < 4; i++) cl.add(box(0.015, 0.1, 0.015, new THREE.MeshBasicMaterial({ color: '#7cc8ff' }), -0.18 + i * 0.12, -0.26 - (i & 1) * 0.07, 0)); g.userData.bob = cl; }
  else if (id === 'h_leaf') { add(box(0.02, 0.2, 0.02, lam('#6a4a2a'), 0, 0.1, 0)); const l = add(new THREE.Mesh(new THREE.CircleGeometry(0.14, 5), lam('#d83a2b', { side: THREE.DoubleSide }))); l.position.set(0.08, 0.24, 0); l.rotation.z = -0.5; }
  return g;
}

// ---------- kart ----------
export function buildKart(equip = DEFAULT_EQUIP, seed = 0) {
  const skin = BY_ID[equip.kart] || BY_ID.k_stock;
  const g = new THREE.Group(), tilt = new THREE.Group(); g.add(tilt);
  const paint = skin.metal ? new THREE.MeshPhongMaterial({ map: paintTex(skin), shininess: 90, specular: '#fff6cc', emissive: skin.glow || '#000', emissiveIntensity: 0.22 })
    : lam('#ffffff', { map: paintTex(skin), emissive: skin.glow || '#000000', emissiveIntensity: skin.glow ? 0.35 : 0 });
  const dark = lam('#24262b'), trim = lam(skin.b), metal = lam('#aeb4bb');
  tilt.add(box(1.25, 0.14, 2.3, dark, 0, 0.3, 0));                    // floor pan
  tilt.add(box(1.02, 0.3, 1.5, paint, 0, 0.5, -0.1));                 // tub
  tilt.add(box(0.72, 0.24, 0.72, paint, 0, 0.46, 0.92));              // nose
  tilt.add(box(1.34, 0.1, 0.16, trim, 0, 0.36, 1.26));                // front bumper
  tilt.add(box(0.28, 0.24, 0.9, trim, 0.66, 0.44, -0.1), box(0.28, 0.24, 0.9, trim, -0.66, 0.44, -0.1)); // side pods
  tilt.add(box(0.8, 0.34, 0.44, dark, 0, 0.6, -0.92));                // engine
  tilt.add(box(0.7, 0.5, 0.1, dark, 0, 0.84, -0.6));                  // seat back
  tilt.add(box(0.06, 0.34, 0.06, metal, 0.42, 0.9, -1.08), box(0.06, 0.34, 0.06, metal, -0.42, 0.9, -1.08), box(1.3, 0.05, 0.34, paint, 0, 1.08, -1.1)); // wing
  const ex = new THREE.CylinderGeometry(0.06, 0.08, 0.34, 8);
  for (const s of [-1, 1]) { const e = new THREE.Mesh(ex, metal); e.rotation.x = Math.PI / 2; e.position.set(0.24 * s, 0.56, -1.22); tilt.add(e); }
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.5, 6), metal); col.position.set(0, 0.8, 0.42); col.rotation.x = -0.9; tilt.add(col);
  const sw = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.035, 6, 14), dark); sw.position.set(0, 0.98, 0.26); sw.rotation.x = -0.9; tilt.add(sw);
  // wheels
  const wg = new THREE.CylinderGeometry(0.33, 0.33, 0.3, 14), hg = new THREE.CylinderGeometry(0.16, 0.16, 0.32, 8), wheels = [];
  for (const [x, z, front] of [[0.72, 0.8, 1], [-0.72, 0.8, 1], [0.76, -0.82, 0], [-0.76, -0.82, 0]]) {
    const piv = new THREE.Group(); piv.position.set(x, 0.33, z);
    const w = new THREE.Mesh(wg, lam('#17181b')); w.rotation.z = Math.PI / 2; const h = new THREE.Mesh(hg, trim); h.rotation.z = Math.PI / 2;
    const roll = new THREE.Group(); roll.add(w, h, box(0.34, 0.08, 0.5, trim)); piv.add(roll); g.add(piv); wheels.push({ piv, roll, front });
  }
  // driver
  const d = new THREE.Group(); d.position.set(0, 0.62, -0.28); tilt.add(d);
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.26, 0.3, 4, 10), trim); torso.position.y = 0.36; d.add(torso);
  const head = new THREE.Group(); head.position.y = 0.92; d.add(head);
  head.add(new THREE.Mesh(new THREE.SphereGeometry(0.29, 16, 12), lam(SKIN[Math.abs(seed) % SKIN.length])));
  const eye = new THREE.SphereGeometry(0.04, 6, 6), em = new THREE.MeshBasicMaterial({ color: '#1b1b1f' });
  for (const s of [-1, 1]) { const e = new THREE.Mesh(eye, em); e.position.set(0.1 * s, 0.04, 0.26); head.add(e); }
  for (const s of [-1, 1]) { const arm = box(0.1, 0.1, 0.5, trim, 0.25 * s, 0.42, 0.3); arm.rotation.x = 0.35; d.add(arm); }
  const hat = buildHat(equip.hat); hat.position.y = 0.27; head.add(hat);
  // soft blob shadow
  const sh = new THREE.Mesh(new THREE.CircleGeometry(1.25, 16), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false }));
  sh.rotation.x = -Math.PI / 2; sh.position.y = 0.04; sh.scale.set(0.8, 1.15, 1); sh.renderOrder = 1; g.add(sh);
  g.scale.setScalar(1.15);
  g.userData = { tilt, wheels, head, hat, driver: d, shadow: sh, wheelSpin: 0 };
  return g;
}

// per-frame cosmetic animation shared by race and showroom
export function animateKart(g, dt, speed, steer, t) {
  const u = g.userData; u.wheelSpin += speed * dt / 0.33;
  for (const w of u.wheels) { w.roll.rotation.x = u.wheelSpin; if (w.front) w.piv.rotation.y = steer * 0.45; }
  u.head.rotation.y = steer * 0.35;
  const h = u.hat.userData; if (h.spin) h.spin.rotation.y += dt * (6 + speed * 0.8); if (h.bob) h.bob.position.y += Math.sin(t * 3) * 0.0016;
}

// little 2D icons for cards (drawn, not downloaded)
export function iconFor(it) {
  if (it.slot === 'kart') return '🏎';
  if (it.slot === 'hat') return ({ h_none: '∅', h_cap: '🧢', h_toque: '❄', h_cone: '▲', h_grad: '🎓', h_prop: '✢', h_brolly: '☂', h_horns: '𐂂', h_crown: '♛', h_halo: '◯', h_duck: '🦆', h_cloud: '☁', h_leaf: '🍁' })[it.id] || '🎩';
  if (it.slot === 'trail') return it.id === 't_none' ? '∅' : '✦';
  return '♪';
}
