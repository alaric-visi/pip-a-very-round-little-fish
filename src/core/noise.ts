/** Noise for shaping models and painting textures at start-up. */
import { SimplexNoise } from 'three/addons/math/SimplexNoise.js';
import type { Random } from './random';

export type Noise3 = (x: number, y: number, z: number) => number;
export type Noise2 = (u: number, v: number) => number;

/** Smooth 3D noise, roughly -1..1. */
export function noise3(random: Random): Noise3 {
  const simplex = new SimplexNoise({ random: random.rand });
  return (x, y, z) => simplex.noise3d(x, y, z);
}

/** Several octaves of `noise`, each twice as fine and half as strong. */
export function fbm3(noise: Noise3, octaves: number): Noise3 {
  return (x, y, z) => {
    let sum = 0;
    for (let i = 0, f = 1; i < octaves; i++, f *= 2) sum += noise(x * f, y * f, z * f) / f;
    return sum;
  };
}

/** Noise in 0..1 over u, v in 0..1 that repeats seamlessly, with `cells` features across. */
function tileNoise(random: Random, cells: number): Noise2 {
  // one extra row and column repeat the first, so lookups never need to wrap
  const stride = cells + 1, grid = new Float32Array(stride * stride);
  for (let y = 0; y < cells; y++) {
    for (let x = 0; x < cells; x++) grid[y * stride + x] = random.rand();
    grid[y * stride + cells] = grid[y * stride];
  }
  grid.copyWithin(cells * stride, 0, stride);
  const fade = (t: number): number => t * t * (3 - 2 * t);
  return (u, v) => {
    const x = (u - Math.floor(u)) * cells, y = (v - Math.floor(v)) * cells;
    const ix = Math.floor(x), iy = Math.floor(y), fx = fade(x - ix), fy = fade(y - iy);
    const i = iy * stride + ix, j = i + stride;
    const top = grid[i] * (1 - fx) + grid[i + 1] * fx;
    const bottom = grid[j] * (1 - fx) + grid[j + 1] * fx;
    return top * (1 - fy) + bottom * fy;
  };
}

/** Seamless multi-octave noise in 0..1. */
export function tileFbm(random: Random, cells: number, octaves: number): Noise2 {
  const layers = Array.from({ length: octaves }, (_, i) => tileNoise(random, cells * 2 ** i));
  const total = 2 - 2 ** (1 - octaves);
  return (u, v) => {
    let sum = 0;
    for (let i = 0, weight = 1; i < octaves; i++, weight /= 2) sum += layers[i](u, v) * weight;
    return sum / total;
  };
}
