// Saved car mods per car id (localStorage, own key). Free in this pass (no money API wired).
const KEY = 'raincity.mods.v1';
export const MOD_OPTIONS = {
  wing: ['none', 'ducktail', 'gt', 'big'],
  skirts: ['none', 'street', 'wide'],
  lip: ['none', 'lip', 'splitter'],
  scoop: ['none', 'scoop'],
  glow: ['none', 'blue', 'pink', 'green'],
};
const readAll = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; } };
export function getMods(carId) { return readAll()[carId] || {}; }
export function setMods(carId, mods) {
  const all = readAll();
  all[carId] = mods;
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* storage blocked */ }
}
