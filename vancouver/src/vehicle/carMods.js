// Car mods (wing, skirts, lip, scoop, underglow) and a plate text quad, attached to a built car.
// attachMods(car, bb, anchors) adds car.setMods(mods) and car.setPlate(text). bb = body bounding box, anchors =
// part seats and plate corners from cars/_shape.js (body space: rear at +Z, nose at -Z).
import * as THREE from 'three';

const BLACK = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.7, metalness: 0.1 });
const GLOW = { blue: 0x2a7bff, pink: 0xff3fae, green: 0x3dff7a };

export function attachMods(car, bb, an = {}) {
  const W = bb.max.x - bb.min.x, H = bb.max.y - bb.min.y, L = bb.max.z - bb.min.z;
  const group = new THREE.Group();
  group.name = 'mods';
  car.body.add(group);
  const parts = [];
  const box = (w, h, d, x, y, z, mat) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    group.add(m);
    parts.push(m);
    return m;
  };
  const paint = () => new THREE.MeshStandardMaterial({ color: car.color || 0xb0121b, roughness: 0.35, metalness: 0.2 });
  const owned = [];

  car.mods = {};
  car.setMods = (mods = {}) => {
    for (const p of parts) { p.removeFromParent(); p.geometry.dispose(); }
    parts.length = 0;
    for (const m of owned) m.dispose();
    owned.length = 0;
    const pm = paint();
    owned.push(pm);
    car.mods = { ...mods };
    mods = Object.fromEntries(Object.entries(mods).filter(([, v]) => v && v !== 'none'));
    // Seats come from the shell (cars/_shape.js anchors). The car's rear is +Z, the nose -Z.
    const deck = an.deck || [];
    const seat = deck[Math.min(2, deck.length - 1)] || [bb.max.z - 0.2, bb.min.y + H * 0.78];
    const edge = deck[0] || seat;
    const [zS, yS] = seat;
    if (mods.wing === 'ducktail') {
      const m = box(W * 0.78, 0.05, 0.16, 0, edge[1] + 0.015, edge[0] - 0.02, pm);
      m.rotation.x = -0.25;
    }
    if (mods.wing === 'gt' || mods.wing === 'big') {
      const big = mods.wing === 'big';
      const h = big ? 0.3 : 0.17;
      const top = yS + h;
      box(W * (big ? 0.9 : 0.8), 0.035, big ? 0.32 : 0.24, 0, top + 0.017, zS + 0.03, BLACK);
      for (const s of [-1, 1]) {
        box(0.035, h + 0.02, 0.1, s * (an.deckBed ? W / 2 - 0.08 : W * 0.27), yS + h / 2 - 0.01, zS, BLACK);
        if (big) box(0.02, 0.16, 0.38, s * W * 0.45, top + 0.02, zS + 0.03, BLACK);
      }
    }
    const sill = an.sill;
    if (mods.skirts && sill) for (const s of [-1, 1]) {
      const wide = mods.skirts === 'wide';
      const x = Math.min(sill.x + (wide ? 0.025 : 0.005), bb.max.x - 0.01);
      box(0.05, wide ? 0.1 : 0.07, sill.z1 - sill.z0, s * x, sill.y + (wide ? 0.03 : 0.04), (sill.z0 + sill.z1) / 2, wide ? BLACK : pm);
    }
    const lip = an.lip;
    if (lip && mods.lip === 'lip') box(W * 0.84, 0.03, 0.12, 0, lip.y - 0.012, lip.z + 0.04, BLACK);
    if (lip && mods.lip === 'splitter') {
      box(W * 0.9, 0.025, 0.22, 0, lip.y - 0.012, lip.z + 0.06, BLACK);
      for (const s of [-1, 1]) box(0.025, 0.05, 0.16, s * W * 0.43, lip.y + 0.01, lip.z + 0.06, BLACK);
    }
    const hood = an.hood || [];
    if (mods.scoop && hood.length) {
      const [z, y] = hood[Math.floor(hood.length / 2)];
      const sl = hood.length > 1 ? (hood[hood.length - 1][1] - hood[0][1]) / (hood[hood.length - 1][0] - hood[0][0]) : 0;
      const m = box(0.36, 0.08, 0.4, 0, y + 0.02, z, pm);
      m.rotation.x = -Math.atan(sl);
    }
    if (GLOW[mods.glow]) {
      const gm = new THREE.MeshBasicMaterial({ color: GLOW[mods.glow], transparent: true, opacity: 0.55, depthWrite: false });
      owned.push(gm);
      const g = box(W * 0.9, 0.01, L * 0.8, 0, bb.min.y + 0.05, (bb.min.z + bb.max.z) / 2, gm);
      g.renderOrder = 3;
    }
  };

  // Painted parts follow later paint changes.
  const baseSetColor = car.setColor;
  car.setColor = (hex, finish) => {
    baseSetColor(hex, finish);
    for (const m of owned) if (m.isMeshStandardMaterial) m.color.setHex(car.color);
  };

  // Plate text: canvas texture on quads 6 mm proud of the plate decals (corners from cars/_shape.js), BC style.
  // Built lazily on the first non-empty setPlate, so cars without a plate cost nothing.
  let canvas = null, tex = null, plateMat = null;
  const plateMeshes = [];
  const buildPlates = () => {
    canvas = document.createElement('canvas');
    canvas.width = 256; canvas.height = 128;
    tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    plateMat = new THREE.MeshBasicMaterial({ map: tex, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    for (const pts of Object.values(an.plates || {})) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pts.flat(), 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
      g.setIndex([0, 1, 2, 0, 2, 3]);
      const m = new THREE.Mesh(g, plateMat);
      m.name = 'plateText';
      car.body.add(m);
      plateMeshes.push(m);
    }
  };
  car.plateText = '';
  car.setPlate = (text) => {
    const t = String(text || '').toUpperCase().replace(/[^A-Z0-9 -]/g, '').slice(0, 8);
    car.plateText = t;
    if (!t && !canvas) return;
    if (!canvas) buildPlates();
    const c = canvas.getContext('2d');
    c.fillStyle = '#f4f5f6'; c.fillRect(0, 0, 256, 128);
    c.fillStyle = '#1d3a8a'; c.fillRect(0, 0, 256, 30);
    c.font = 'bold 20px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#ffffff';
    c.fillText('BRITISH COLUMBIA', 128, 16, 240);
    c.fillStyle = '#1d3a8a';
    c.font = `bold ${t.length > 6 ? 62 : 78}px sans-serif`;
    c.fillText(t, 128, 82, 244);
    tex.needsUpdate = true;
    for (const m of plateMeshes) m.visible = t.length > 0;
  };
  const baseDispose = car.dispose;
  car.dispose = () => {
    car.setMods({});
    for (const m of owned) m.dispose();
    owned.length = 0;
    for (const m of plateMeshes) m.geometry.dispose();
    if (plateMat) { plateMat.dispose(); tex.dispose(); }
    baseDispose();
  };
  return car;
}
