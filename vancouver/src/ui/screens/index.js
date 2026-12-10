// Screen registry of the UI system.
//
// BUILTIN screens are owned by the UI (title, main, pause, options, credits).
// EXTERNAL is the hook for everybody else: a screen owner may add ONE line here
//     ['garage', './garage.js'],
// The module is imported when the UI starts and may export any of
//     export function register(ui, game) { ui.registerScreen('garage', {...}) }
//     export default {create(root, game, ui) {...}, ...}          (a screen definition)
//     export default (game, ui) => ({create(root) {...}, ...})    (a factory)
// A module that fails to load is logged and skipped; the menus then answer "not available yet".
// Screens can also be registered at any later time with game.systems.ui.registerScreen(name, def)
// (for example from a 'booted' handler of the owning system).
import title from './title.js';
import main from './main.js';
import pause from './pause.js';
import options from './options.js';
import credits from './credits.js';
import register from './register.js';

const BUILTIN = { title, main, pause, options, credits, register };
const EXTERNAL = [
  // ['name', './file.js'],
  ['map', './map.js'], // full-screen map + teleport (agent ui-map); also starts the minimap and GPS systems
  ['export', './export.js'], // asset export info + link to export.html (agent export)
  ['help', './help.js'], // controls and help (F1, pause, main menu)
];

function adopt(name, mod, ui, game) {
  if (typeof mod.register === 'function') return mod.register(ui, game);
  let def = mod.default ?? mod.screen;
  if (typeof def === 'function') def = def(game, ui);
  if (def) ui.registerScreen(name, def);
  else console.warn(`[ui] screen module "${name}" exports neither register() nor a default definition`);
}

export async function registerScreens(ui, game) {
  for (const name in BUILTIN) ui.registerScreen(name, BUILTIN[name](game, ui));
  await Promise.all(EXTERNAL.map(async ([name, path]) => {
    try {
      adopt(name, await import(new URL(path, import.meta.url).href), ui, game);
    } catch (err) {
      console.warn(`[ui] screen module "${name}" unavailable: ${err && err.message}`);
    }
  }));
}
