// Post-processing for the visual layer (M6-02): HDR render target, bloom on
// the accent colours, and the final output (colour-space) pass.
//
// Only accents bloom. The charcoal environment and gray cars sit below the
// luminance threshold, while accent colours are boosted above 1 by the GLOW
// multipliers in palette.js. Bloom strength is tunable at runtime
// (setBloom) and strength 0 skips the bloom pass entirely, so it can be
// switched off on a weak GPU.
//
// Read-only with respect to the sim: this module only touches the GPU.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export const BLOOM_DEFAULTS = Object.freeze({
  strength: 0.9, // 0 disables the pass
  radius: 0.55, // spread of the glow, 0 to 1
  threshold: 0.35, // linear luminance below which nothing blooms
});

export function createPostFx({ renderer, scene, camera, width, height, pixelRatio = 1, bloom = {} }) {
  const settings = { ...BLOOM_DEFAULTS, ...bloom };

  // Half-float target so accent colours above 1.0 survive until the bloom
  // pass; 4x MSAA keeps car edges clean (the composer loses canvas MSAA).
  const target = new THREE.WebGLRenderTarget(width * pixelRatio, height * pixelRatio, {
    type: THREE.HalfFloatType,
    samples: 4,
  });
  const composer = new EffectComposer(renderer, target);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(width, height);

  composer.addPass(new RenderPass(scene, camera));
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(width, height),
    settings.strength,
    settings.radius,
    settings.threshold,
  );
  bloomPass.enabled = settings.strength > 0;
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());

  return {
    render() {
      composer.render();
    },
    setSize(w, h, pr = pixelRatio) {
      composer.setPixelRatio(pr);
      composer.setSize(w, h);
    },
    /** Update any of {strength, radius, threshold}. Returns the new settings. */
    setBloom(next = {}) {
      Object.assign(settings, next);
      bloomPass.strength = settings.strength;
      bloomPass.radius = settings.radius;
      bloomPass.threshold = settings.threshold;
      bloomPass.enabled = settings.strength > 0;
      return { ...settings };
    },
    getBloom() {
      return { ...settings };
    },
    dispose() {
      composer.dispose();
      target.dispose();
    },
  };
}
