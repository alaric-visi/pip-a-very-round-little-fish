/** Fine surface detail for sand and rock, baked into small repeating textures. */
import * as THREE from 'three';
import { TAU, smoothstep } from '../core/math';
import { tileFbm } from '../core/noise';
import { createRandom } from '../core/random';
import { bakeRelief } from './canvas';

const SIZE = 512;

/** Wind-blown style ripples. Alpha holds grain speckle. */
export function bakeSand(anisotropy: number): THREE.DataTexture {
  const random = createRandom(501);
  const warp = tileFbm(random, 3, 3), fine = tileFbm(random, 48, 2), patches = tileFbm(random, 3, 2);
  return bakeRelief({
    width: SIZE, height: SIZE, tile: true, anisotropy,
    relief: (u, v) => {
      const phase = TAU * (11 * v + 2 * u) + warp(u, v) * 13;
      const ridge = Math.pow(0.5 + 0.5 * Math.sin(phase + 0.5 * Math.sin(phase)), 1.4); // steeper on one side
      return ridge * (0.35 + 0.5 * patches(u, v)) + 0.14 * fine(u, v);
    },
    extra: () => random.rand(),
    slope: () => [5, 5],
  });
}

/** Pitted, cracked stone. Alpha holds broad patches for moss and algae. */
export function bakeRock(anisotropy: number): THREE.DataTexture {
  const random = createRandom(502);
  const rough = tileFbm(random, 6, 5), crack = tileFbm(random, 4, 4), pits = tileFbm(random, 26, 2);
  const patches = tileFbm(random, 4, 4);
  return bakeRelief({
    width: SIZE, height: SIZE, tile: true, anisotropy,
    relief: (u, v) => {
      const cracks = smoothstep(0, 0.05, Math.abs(crack(u, v) - 0.5));
      return rough(u, v) * 0.75 * (0.45 + 0.55 * cracks) + 0.25 * smoothstep(0.25, 0.5, pits(u, v));
    },
    extra: patches,
    slope: () => [7, 7],
  });
}

/**
 * `triplanar(tex, p, n, bump)`: sample a relief texture from three sides so it
 * never stretches. Returns height in b and patches in a; `n` (world space) is
 * tilted by the relief.
 */
export const TRIPLANAR_GLSL = /* glsl */ `
  vec4 triplanar(sampler2D tex, vec3 p, inout vec3 n, float bump) {
    vec3 w = n * n;
    w *= w;
    w /= w.x + w.y + w.z;
    vec4 x = texture2D(tex, p.zy), y = texture2D(tex, p.xz), z = texture2D(tex, p.xy);
    vec3 tilt = vec3(0.0, x.y - 0.5, x.x - 0.5) * w.x
              + vec3(y.x - 0.5, 0.0, y.y - 0.5) * w.y
              + vec3(z.x - 0.5, z.y - 0.5, 0.0) * w.z;
    n = normalize(n + tilt * bump);
    return x * w.x + y * w.y + z * w.z;
  }
  vec3 toWorld(vec3 n) { return normalize((vec4(n, 0.0) * viewMatrix).xyz); }
  vec3 toView(vec3 n) { return normalize((viewMatrix * vec4(n, 0.0)).xyz); }`;
