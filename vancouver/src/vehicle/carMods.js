// Car mods (wing, skirts, lip, scoop, underglow) and a plate text quad, attached to a built car.
// attachMods(car, bb) adds car.setMods(mods) and car.setPlate(text). bb = body bounding box (car space, +Z forward).
import * as THREE from 'three';

const BLACK = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.7, metalness: 0.1 });
const GLOW = { blue: 0x2a7bff, pink: 0xff3fae, green: 0x3dff7a };

export function attachMods(car, bb) {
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
    const yTop = bb.min.y + H * 0.78, zR = bb.min.z + 0.12, zF = bb.max.z - 0.08;
    if (mods.wing === 'ducktail') box(W * 0.8, 0.06, 0.2, 0, yTop - 0.05, zR + 0.05, pm);
    if (mods.wing === 'gt') {
      box(W * 0.86, 0.04, 0.3, 0, yTop + 0.22, zR, BLACK);
      box(0.04, 0.24, 0.12, -W * 0.25, yTop + 0.1, zR, BLACK);
      box(0.04, 0.24, 0.12, W * 0.25, yTop + 0.1, zR, BLACK);
    }
    if (mods.wing === 'big') {
      box(W * 0.96, 0.05, 0.38, 0, yTop + 0.36, zR - 0.08, BLACK);
      for (const s of [-1, 1]) {
        box(0.03, 0.22, 0.42, s * W * 0.48, yTop + 0.32, zR - 0.08, BLACK);
        box(0.05, 0.38, 0.1, s * W * 0.3, yTop + 0.16, zR, BLACK);
      }
    }
    if (mods.skirts) for (const s of [-1, 1]) {
      box(0.06, 0.08, L * 0.5, s * (W / 2 - 0.02 + (mods.skirts === 'wide' ? 0.04 : 0)), bb.min.y + 0.12, (bb.min.z + bb.max.z) / 2, mods.skirts === 'wide' ? BLACK : pm);
    }
    if (mods.lip === 'lip') box(W * 0.88, 0.03, 0.1, 0, bb.min.y + 0.14, zF + 0.04, BLACK);
    if (mods.lip === 'splitter') {
      box(W * 0.94, 0.025, 0.22, 0, bb.min.y + 0.12, zF + 0.08, BLACK);
      for (const s of [-1, 1]) box(0.14, 0.02, 0.08, s * W * 0.46, bb.min.y + 0.3, zF - 0.02, BLACK);
    }
    if (mods.scoop) box(0.36, 0.08, 0.4, 0, bb.min.y + H * 0.62, bb.max.z - L * 0.28, pm);
    if (GLOW[mods.glow]) {
      const gm = new THREE.MeshBasicMaterial({ color: GLOW[mods.glow], transparent: true, opacity: 0.55, depthWrite: false });
      owned.push(gm);
      const g = box(W * 0.9, 0.01, L * 0.8, 0, bb.min.y + 0.05, (bb.min.z + bb.max.z) / 2, gm);
      g.renderOrder = 3;
    }
  };

  // Plate text: canvas texture on a quad just proud of the rear plate decal (BC style).
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 128;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const plateMat = new THREE.MeshBasicMaterial({ map: tex, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const plateGeo = new THREE.PlaneGeometry(0.31, 0.155);
  const rear = new THREE.Mesh(plateGeo, plateMat);
  rear.rotation.y = Math.PI;
  rear.visible = false;
  car.body.add(rear);
  car.plateText = '';
  car.setPlate = (text, y, z) => {
    const t = String(text || '').toUpperCase().replace(/[^A-Z0-9 -]/g, '').slice(0, 8);
    car.plateText = t;
    if (y != null) rear.position.set(0, y, z);
    const c = canvas.getContext('2d');
    c.fillStyle = '#f4f5f6'; c.fillRect(0, 0, 256, 128);
    c.fillStyle = '#1d3a8a'; c.fillRect(0, 0, 256, 18);
    c.font = 'bold 14px sans-serif'; c.textAlign = 'center'; c.fillStyle = '#ffffff';
    c.fillText('BRITISH COLUMBIA', 128, 14);
    c.fillStyle = '#1d3a8a';
    c.font = `bold ${t.length > 6 ? 54 : 70}px sans-serif`;
    c.textBaseline = 'middle';
    c.fillText(t, 128, 76, 244);
    tex.needsUpdate = true;
    rear.visible = t.length > 0;
  };
  rear.position.set(0, bb.min.y + H * 0.38, bb.min.z - 0.01);
  const baseDispose = car.dispose;
  car.dispose = () => {
    car.setMods({});
    plateGeo.dispose(); plateMat.dispose(); tex.dispose();
    baseDispose();
  };
  return car;
}
