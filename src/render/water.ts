/**
 * What being underwater does to every surface: shared uniforms, moving
 * caustics, and highlights that roll off softly instead of clipping.
 *
 * `patchSurface` adds these to a standard three.js material, and lets the
 * caller bend the vertices or repaint the surface with a few lines of GLSL.
 */
import * as THREE from 'three';
import { MOTION } from '../core/motion';
import type { Theme } from '../theme';
import { CAUSTIC_BASE } from './caustics';

/** Direction to the sun: upper left, matching the light shafts. */
export const SUN: Readonly<THREE.Vector3> = new THREE.Vector3(-3, 8, 6).normalize();

export interface Water {
  /** One set of uniforms, shared by every material that uses water. */
  readonly uniforms: ReturnType<typeof createUniforms>;
  applyTheme(theme: Theme, t: number): void;
}

const createUniforms = (caustics: THREE.Texture) => ({
  uTime: { value: 0 },
  /** Ambient sway, 0.5 for people who prefer reduced motion. */
  uMotion: { value: MOTION },
  uCausticMap: { value: caustics },
  uCausticStrength: { value: 0.6 },
  uSunColor: { value: new THREE.Color('#fff0cf') },
  /** Night-time glow, 0..1, pulsing slowly. */
  uGlow: { value: 0 },
  /** Pixels per world unit at distance 1, for point sprites. */
  uPixelsPerUnit: { value: 300 },
});

export function createWater(caustics: THREE.Texture): Water {
  const uniforms = createUniforms(caustics);
  return {
    uniforms,
    applyTheme(theme, t) {
      theme.color(uniforms.uSunColor.value, 'key').multiplyScalar(theme.number('keyI'));
      uniforms.uCausticStrength.value = theme.number('causticI');
      uniforms.uGlow.value = theme.number('glow') * (0.7 + 0.3 * Math.sin(t * 1.8));
    },
  };
}

/**
 * `causticLight(worldPos)`: 0 in still water, rising along the bright lines.
 * `softHighlights(color)`: bend values near white over a shoulder, keeping their hue.
 */
export const WATER_GLSL = /* glsl */ `
  uniform sampler2D uCausticMap;
  uniform float uCausticStrength;
  float causticLight(vec3 p) {
    vec2 uv = (p.xz - p.y * vec2(${(SUN.x / SUN.y).toFixed(4)}, ${(SUN.z / SUN.y).toFixed(4)})) * 0.26;
    float c = texture2D(uCausticMap, uv).r * ${(1 / CAUSTIC_BASE).toFixed(3)};
    return min(max(c - 0.6, 0.0), 2.6);
  }
  vec3 softHighlights(vec3 c) {
    float peak = max(c.r, max(c.g, c.b));
    return peak > 0.7 ? c * (0.7 + 0.3 * (1.0 - exp((0.7 - peak) / 0.3))) / peak : c;
  }`;

export interface SurfacePatch {
  /** Names the shader; materials with the same key must have the same GLSL. */
  key: string;
  uniforms?: Record<string, THREE.IUniform>;
  /** Declarations for the vertex and fragment shaders. */
  vertexPars?: string;
  fragmentPars?: string;
  /** Must declare `vec3 objectNormal`. */
  normal?: string;
  /** Must declare `vec3 transformed`. */
  position?: string;
  /** May change `diffuseColor`. */
  color?: string;
  /** May change `normal` (view space). */
  relief?: string;
  /** May add to `totalEmissiveRadiance`. */
  glow?: string;
}

const inject = (shader: string, chunk: string, code: string): string => {
  const include = `#include <${chunk}>`;
  if (!shader.includes(include)) throw new Error(`three.js shader no longer has ${include}`);
  return shader.replace(include, code);
};
const after = (shader: string, chunk: string, code = ''): string =>
  inject(shader, chunk, `#include <${chunk}>\n${code}`);

const VERTEX_PARS = /* glsl */ `
  uniform float uTime;
  uniform float uMotion;`;

/** Light `material` like something underwater, with any changes in `patch`. */
export function patchSurface<T extends THREE.MeshStandardMaterial>(material: T, water: Water, patch: SurfacePatch): T {
  material.customProgramCacheKey = () => `water:${patch.key}`;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, water.uniforms, patch.uniforms);

    let v = after(shader.vertexShader, 'common', `${VERTEX_PARS}\nvarying vec3 vWaterPos;\n${patch.vertexPars ?? ''}`);
    if (patch.normal) v = inject(v, 'beginnormal_vertex', patch.normal);
    if (patch.position) v = inject(v, 'begin_vertex', patch.position);
    v = after(v, 'project_vertex', /* glsl */ `
      vec4 waterPos = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        waterPos = instanceMatrix * waterPos;
      #endif
      vWaterPos = (modelMatrix * waterPos).xyz;`);
    shader.vertexShader = v;

    let f = after(shader.fragmentShader, 'common', /* glsl */ `
      uniform float uTime;
      uniform float uGlow;
      uniform vec3 uSunColor;
      varying vec3 vWaterPos;
      ${WATER_GLSL}
      ${patch.fragmentPars ?? ''}`);
    f = after(f, 'color_fragment', patch.color);
    f = after(f, 'normal_fragment_maps', patch.relief);
    f = after(f, 'emissivemap_fragment', patch.glow);
    // Only direct light is focused, so shaded and shadowed sides stay calm.
    f = after(f, 'lights_fragment_end',
      'reflectedLight.directDiffuse *= 0.92 + causticLight(vWaterPos) * uCausticStrength;');
    f = inject(f, 'opaque_fragment', 'outgoingLight = softHighlights(outgoingLight);\n#include <opaque_fragment>');
    shader.fragmentShader = f;
  };
  return material;
}

/** Shadow-pass material for a mesh whose patch moves its vertices. */
export function patchShadow(water: Water, patch: SurfacePatch): THREE.MeshDepthMaterial {
  const material = new THREE.MeshDepthMaterial();
  material.customProgramCacheKey = () => `water-shadow:${patch.key}`;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, water.uniforms, patch.uniforms);
    const v = after(shader.vertexShader, 'common', `${VERTEX_PARS}\n${patch.vertexPars ?? ''}`);
    shader.vertexShader = patch.position ? inject(v, 'begin_vertex', patch.position) : v;
  };
  return material;
}
