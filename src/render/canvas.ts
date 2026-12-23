/** Helpers for making textures at start-up: nothing is downloaded. */
import * as THREE from 'three';
import { clamp } from '../core/math';
import type { Noise2 } from '../core/noise';

export function makeCanvas(w: number, h: number): { canvas: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('2D canvas is not available');
  return { canvas, g };
}

export function canvasTexture(canvas: HTMLCanvasElement, anisotropy = 1): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = anisotropy;
  return texture;
}

/** Paint a texture pixel by pixel. `shade` returns [grey, alpha] in 0..1; u runs right, v runs down. */
export function paintPixels(
  w: number, h: number, shade: (u: number, v: number) => readonly [grey: number, alpha: number],
): THREE.CanvasTexture {
  const { canvas, g } = makeCanvas(w, h);
  const img = g.createImageData(w, h), d = img.data;
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i += 4) {
      const [grey, alpha] = shade((x + 0.5) / w, (y + 0.5) / h);
      d[i] = d[i + 1] = d[i + 2] = Math.round(255 * grey);
      d[i + 3] = Math.round(255 * clamp(alpha, 0, 1));
    }
  }
  g.putImageData(img, 0, 0);
  return canvasTexture(canvas);
}

export interface ReliefOptions {
  width: number;
  height: number;
  /** Surface height, 0..1. Must repeat in u (and in v, if the texture tiles). */
  relief: Noise2;
  /** Extra 0..1 value stored in alpha. */
  extra?: Noise2;
  /** How strongly height tilts the surface along u and v; may vary by row. */
  slope: (v: number) => readonly [x: number, y: number];
  /** What blue holds: the height, or the normal's z for use as a three.js normal map. */
  blue?: 'height' | 'normal';
  /** Repeat in v as well as u. */
  tile: boolean;
  anisotropy: number;
}

/** Bake a surface into one texture: normal x, y in RG, height (or normal z) in B, `extra` in A. */
export function bakeRelief(o: ReliefOptions): THREE.DataTexture {
  const { width: w, height: h } = o;
  const heights = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) heights[y * w + x] = o.relief((x + 0.5) / w, (y + 0.5) / h);
  }
  const row = (y: number): number => (o.tile ? (y + h) % h : clamp(y, 0, h - 1)) * w;
  const data = new Uint8Array(w * h * 4);
  const pack = (n: number): number => Math.round(255 * clamp(n, 0, 1));
  for (let y = 0; y < h; y++) {
    const [sx, sy] = o.slope((y + 0.5) / h);
    for (let x = 0; x < w; x++) {
      const nx = (heights[y * w + ((x + w - 1) % w)] - heights[y * w + ((x + 1) % w)]) * sx;
      const ny = (heights[row(y - 1) + x] - heights[row(y + 1) + x]) * sy;
      const len = Math.hypot(nx, ny, 1), i = (y * w + x) * 4;
      data[i] = pack(0.5 + (0.5 * nx) / len);
      data[i + 1] = pack(0.5 + (0.5 * ny) / len);
      data[i + 2] = pack(o.blue === 'normal' ? 0.5 + 0.5 / len : heights[y * w + x]);
      data[i + 3] = pack(o.extra ? o.extra((x + 0.5) / w, (y + 0.5) / h) : 1);
    }
  }
  const texture = new THREE.DataTexture(data, w, h);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = o.tile ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = o.anisotropy;
  texture.needsUpdate = true;
  return texture;
}
