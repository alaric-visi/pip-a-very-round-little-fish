/**
 * Moving caustics, drawn once per frame into a small repeating texture that
 * every surface in the scene shares.
 *
 * A flat grid of light stands in for the water surface. Each vertex is bent by
 * the slope of a few travelling waves, and where the grid bunches up the light
 * is focused: a triangle's brightness is how much it shrank. The waves fit the
 * tile a whole number of times, so the result repeats without a seam.
 */
import * as THREE from 'three';
import { TAU } from '../core/math';
import { createRandom } from '../core/random';

const SIZE = 512;
const GRID = 120;
/** How far the grid overhangs the tile, so light bent in from next door is included. */
const MARGIN = 0.12;
/** Brightness stored for unfocused light; leaves headroom for the bright lines. */
export const CAUSTIC_BASE = 0.2;

function waveGlsl(): string {
  const { rr } = createRandom(77);
  const waves = Array.from({ length: 14 }, () => {
    const angle = rr(0, TAU), k = rr(1.5, 7);
    const kx = Math.round(Math.cos(angle) * k), ky = Math.round(Math.sin(angle) * k) || 1;
    const len = Math.hypot(kx, ky);
    const amp = 0.045 / (len * Math.sqrt(len));
    const speed = 0.42 * Math.sqrt(len); // longer waves travel faster, like real ones
    return `bend += vec2(${kx}.0, ${ky}.0) * ${(amp / len).toFixed(5)} * cos(${TAU.toFixed(5)} * dot(p, vec2(${kx}.0, ${ky}.0)) + uTime * ${speed.toFixed(4)} + ${rr(0, TAU).toFixed(4)});`;
  });
  return waves.join('\n    ');
}

const vertexShader = /* glsl */ `
  uniform float uTime;
  varying vec2 vFrom;
  void main() {
    vec2 p = position.xy;
    vec2 bend = vec2(0.0);
    ${waveGlsl()}
    vFrom = p;
    gl_Position = vec4((p + bend) * 2.0 - 1.0, 0.0, 1.0);
  }`;

const fragmentShader = /* glsl */ `
  varying vec2 vFrom;
  void main() {
    vec2 a = dFdx(vFrom), b = dFdy(vFrom);
    float focus = abs(a.x * b.y - a.y * b.x) * ${(SIZE * SIZE).toFixed(1)};
    gl_FragColor = vec4(min(focus, 6.0) * ${CAUSTIC_BASE.toFixed(3)});
  }`;

export interface Caustics {
  readonly texture: THREE.Texture;
  render(t: number): void;
}

export function createCaustics(renderer: THREE.WebGLRenderer): Caustics {
  const target = new THREE.WebGLRenderTarget(SIZE, SIZE, {
    format: THREE.RedFormat,
    depthBuffer: false,
    wrapS: THREE.RepeatWrapping,
    wrapT: THREE.RepeatWrapping,
    minFilter: THREE.LinearMipmapLinearFilter, // keeps the far sand from shimmering
    generateMipmaps: true,
    anisotropy: 4,
  });
  const geometry = new THREE.PlaneGeometry(1 + 2 * MARGIN, 1 + 2 * MARGIN, GRID, GRID);
  geometry.translate(0.5, 0.5, 0);
  const uniforms = { uTime: { value: 0 } };
  const material = new THREE.ShaderMaterial({
    uniforms, vertexShader, fragmentShader,
    side: THREE.DoubleSide, // folded light is flipped over
    transparent: true, depthTest: false, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  const camera = new THREE.Camera();

  function render(t: number): void {
    uniforms.uTime.value = t;
    renderer.setRenderTarget(target);
    renderer.render(mesh, camera);
    renderer.setRenderTarget(null);
  }

  return { texture: target.texture, render };
}
