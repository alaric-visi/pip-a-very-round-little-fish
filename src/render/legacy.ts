/**
 * Settings that keep the look of the original page, which was written for
 * three.js r128.
 *
 * - r128 treated every colour and texture as already linear and wrote pixels
 *   to the screen unchanged. Current three.js converts sRGB colours to linear
 *   and back, which makes every hand-picked colour in this scene look washed
 *   out. `useLegacyColor()` turns that off.
 * - r128 lights used "legacy" units, where the shader multiplied direct and
 *   hemisphere light by π. Current three.js uses physical units, so the
 *   original intensities are scaled by `LEGACY_LIGHT_SCALE` to match.
 */
import * as THREE from 'three';

export const LEGACY_LIGHT_SCALE = Math.PI;

/** Call before any THREE.Color is created. */
export function useLegacyColor(renderer?: THREE.WebGLRenderer): void {
  THREE.ColorManagement.enabled = false;
  if (renderer) renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
}
