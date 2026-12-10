// Studio lighting for the showroom and the thumbnail renderer.
//
// Car materials are lit by the shared uniforms (src/render/shaderlib.js) that the sky system rewrites
// every frame from the time of day. While the showroom is visible we overwrite them AFTER the sky has
// run (garage.lateUpdate) with a fixed neutral look, so the stage is identical at noon, at night and in
// the rain. Nothing has to be restored by hand while a sky system exists (it writes everything again on
// its next update); save()/restore() cover the thumbnail renderer and games without a sky.
//
//   const studio = createStudio(game)
//   studio.apply(look?)      overwrite uniforms + stock lights + scene fog with a look (default SHOWROOM_LOOK)
//   studio.save() / studio.restore()
//   SHOWROOM_LOOK, THUMB_LOOK
import * as THREE from 'three';
import { sharedUniforms, syncSceneFog } from '../render/shaderlib.js';

// Colours are linear RGB. sunDir points towards the key light (the camera sits on +Z of the stage).
export const SHOWROOM_LOOK = {
  sunDir: [0.38, 0.8, 0.47],
  sunColor: [1.02, 0.99, 0.94],
  skyAmbient: [0.4, 0.44, 0.52],
  groundAmbient: [0.13, 0.14, 0.19],
  skyTop: [0.95, 0.98, 1.05], // the soft box the paint "reflects"
  skyHorizon: [0.1, 0.13, 0.2],
  groundColor: [0.02, 0.025, 0.04],
  night: 0,
  wet: 0,
};
export const THUMB_LOOK = {
  ...SHOWROOM_LOOK,
  skyAmbient: [0.5, 0.53, 0.6],
  groundAmbient: [0.22, 0.22, 0.26],
  skyHorizon: [0.3, 0.33, 0.4],
  groundColor: [0.08, 0.08, 0.1],
};

const COLOR_KEYS = ['uSunColor', 'uSkyAmbient', 'uGroundAmbient', 'uFogColor', 'uSkyTop', 'uSkyHorizon', 'uGroundColor'];

export function createStudio(game) {
  const U = sharedUniforms;
  const saved = {
    colors: COLOR_KEYS.map(() => new THREE.Color()),
    sunDir: new THREE.Vector3(),
    fog: new THREE.Vector4(),
    night: 0,
    wet: 0,
    clear: new THREE.Color(),
    clearAlpha: 1,
    valid: false,
  };
  let sunLight = null;
  let hemiLight = null;
  let lightsLooked = false;

  /** The sky system's lights for stock three materials (found once; absent without a sky). */
  function findLights() {
    if (lightsLooked && (!sunLight || sunLight.parent)) return;
    lightsLooked = true;
    sunLight = game.scene.getObjectByName('skySun') || null;
    hemiLight = game.scene.getObjectByName('skyHemi') || null;
  }

  return {
    get hasSkyLights() {
      findLights();
      return !!sunLight;
    },

    apply(look = SHOWROOM_LOOK) {
      U.uSunDir.value.set(look.sunDir[0], look.sunDir[1], look.sunDir[2]).normalize();
      U.uSunColor.value.setRGB(look.sunColor[0], look.sunColor[1], look.sunColor[2]);
      U.uSkyAmbient.value.setRGB(look.skyAmbient[0], look.skyAmbient[1], look.skyAmbient[2]);
      U.uGroundAmbient.value.setRGB(look.groundAmbient[0], look.groundAmbient[1], look.groundAmbient[2]);
      U.uSkyTop.value.setRGB(look.skyTop[0], look.skyTop[1], look.skyTop[2]);
      U.uSkyHorizon.value.setRGB(look.skyHorizon[0], look.skyHorizon[1], look.skyHorizon[2]);
      U.uGroundColor.value.setRGB(look.groundColor[0], look.groundColor[1], look.groundColor[2]);
      U.uFogColor.value.setRGB(0, 0, 0);
      U.uFogParams.value.x = 0; // no fog inside the studio
      U.uNight.value = look.night;
      U.uWet.value = look.wet;
      syncSceneFog(game.scene);
      findLights();
      if (sunLight) {
        sunLight.color.copy(U.uSunColor.value);
        sunLight.position.copy(U.uSunDir.value).multiplyScalar(1000);
      }
      if (hemiLight) {
        hemiLight.color.copy(U.uSkyAmbient.value);
        hemiLight.groundColor.copy(U.uGroundAmbient.value);
      }
    },

    save() {
      COLOR_KEYS.forEach((k, i) => saved.colors[i].copy(U[k].value));
      saved.sunDir.copy(U.uSunDir.value);
      saved.fog.copy(U.uFogParams.value);
      saved.night = U.uNight.value;
      saved.wet = U.uWet.value;
      game.renderer.getClearColor(saved.clear);
      saved.clearAlpha = game.renderer.getClearAlpha();
      saved.valid = true;
    },

    restore() {
      if (!saved.valid) return;
      COLOR_KEYS.forEach((k, i) => U[k].value.copy(saved.colors[i]));
      U.uSunDir.value.copy(saved.sunDir);
      U.uFogParams.value.copy(saved.fog);
      U.uNight.value = saved.night;
      U.uWet.value = saved.wet;
      syncSceneFog(game.scene);
      game.renderer.setClearColor(saved.clear, saved.clearAlpha);
      findLights();
      if (sunLight) {
        sunLight.color.copy(U.uSunColor.value);
        sunLight.position.copy(U.uSunDir.value).multiplyScalar(1000);
      }
      if (hemiLight) {
        hemiLight.color.copy(U.uSkyAmbient.value);
        hemiLight.groundColor.copy(U.uGroundAmbient.value);
      }
    },
  };
}
