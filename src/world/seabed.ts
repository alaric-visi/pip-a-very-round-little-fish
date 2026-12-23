/** Rippled sand with caustics, glints, shadows and soft shading round the rocks. */
import * as THREE from 'three';
import { clamp, smoothstep } from '../core/math';
import { SUN, WATER_GLSL, type Water } from '../render/water';
import type { Theme } from '../theme';
import type { View } from '../view';
import type { Footprint } from './rocks';

export const SAND_Y = -2.3;

/** Dune height. Keep in step with DUNE_GLSL, which shapes the sand mesh on the GPU. */
export const duneH = (x: number, z: number): number =>
  0.16 * Math.sin(x * 0.35 + 1.3) * Math.cos(z * 0.3) +
  0.07 * Math.sin(x * 0.9 + z * 0.6) +
  0.05 * Math.cos(z * 1.1 - x * 0.4);

/** World-space height of the sand surface. */
export const sandAt = (x: number, z: number): number => SAND_Y + duneH(x, z);

const DUNE_GLSL = /* glsl */ `
  float duneH(vec2 p) {
    return 0.16 * sin(p.x * 0.35 + 1.3) * cos(p.y * 0.3)
         + 0.07 * sin(p.x * 0.9 + p.y * 0.6)
         + 0.05 * cos(p.y * 1.1 - p.x * 0.4);
  }`;

/** Square of sand covered by the contact-shade texture: centre z, and size. */
const SHADE_Z = -9;
const SHADE_SPAN = 44;

const vertexShader = /* glsl */ `
  varying vec3 vWorld;
  varying vec3 vN;
  varying float vDepth;
  #include <common>
  #include <fog_pars_vertex>
  #include <shadowmap_pars_vertex>
  ${DUNE_GLSL}
  void main() {
    vec3 p = position;
    p.y += duneH(p.xz);
    float e = 0.06;
    float hx = duneH(p.xz + vec2(e, 0.0)) - duneH(p.xz - vec2(e, 0.0));
    float hz = duneH(p.xz + vec2(0.0, e)) - duneH(p.xz - vec2(0.0, e));
    vN = normalize(vec3(-hx, 2.0 * e, -hz));
    vec3 transformedNormal = (viewMatrix * vec4(vN, 0.0)).xyz;
    vec4 worldPosition = modelMatrix * vec4(p, 1.0);
    vWorld = worldPosition.xyz;
    vec4 mvPosition = viewMatrix * worldPosition;
    vDepth = -mvPosition.z;
    gl_Position = projectionMatrix * mvPosition;
    #include <shadowmap_vertex>
    #include <fog_vertex>
  }`;

const fragmentShader = /* glsl */ `
  uniform vec3 uSand;
  uniform vec3 uSandDark;
  uniform vec3 uCaustic;
  uniform vec4 uShadow;
  uniform vec3 uLightDir;
  uniform vec2 uFade;
  uniform sampler2D uRipples;
  uniform sampler2D uShade;
  varying vec3 vWorld;
  varying vec3 vN;
  varying float vDepth;
  #include <common>
  #include <fog_pars_fragment>
  #include <bsdfs>
  #include <lights_pars_begin>
  #include <shadowmap_pars_fragment>
  #include <shadowmask_pars_fragment>
  ${WATER_GLSL}
  void main() {
    vec2 p = vWorld.xz;

    // Two sizes of ripple, blended in patches so the pattern never looks tiled.
    vec4 broad = texture2D(uRipples, p * 0.031);
    vec4 r1 = texture2D(uRipples, p * 0.29);
    vec4 r2 = texture2D(uRipples, mat2(0.88, 0.47, -0.47, 0.88) * p * 0.43 + 0.37);
    vec4 ripple = mix(r1, r2, smoothstep(0.25, 0.5, broad.b));
    vec4 grain = texture2D(uRipples, p * 1.7);
    vec3 n = normalize(vN + vec3((ripple.xy - 0.5) * 1.15 + (grain.xy - 0.5) * 0.35, 0.0).xzy);

    vec3 col = mix(uSandDark, uSand, clamp(0.3 + broad.b * 0.55 + ripple.b * 0.6, 0.0, 1.0));
    col *= 0.9 + 0.2 * grain.a;
    col *= 0.42 + 0.68 * max(dot(n, uLightDir), 0.0);
    col *= texture2D(uShade, (p - vec2(0.0, ${SHADE_Z.toFixed(1)})) / ${SHADE_SPAN.toFixed(1)} + 0.5).r;

    float under = uShadow.z * (1.0 - smoothstep(0.0, uShadow.w, length(p - uShadow.xy)));
    float sun = getShadowMask() * (1.0 - under);
    col *= 0.58 + 0.42 * sun;
    col += uCaustic * uSand * causticLight(vWorld) * uCausticStrength * sun * (0.45 + 0.55 * n.y);

    // A few grains catch the light.
    vec3 toEye = normalize(cameraPosition - vWorld);
    float glint = pow(max(dot(reflect(-uLightDir, n), toEye), 0.0), 6.0) * smoothstep(0.93, 1.0, grain.a);
    col += uCaustic * glint * 0.5 * sun * (1.0 - smoothstep(5.0, 13.0, vDepth));

    gl_FragColor = vec4(softHighlights(col), 1.0);
    #include <fog_fragment>
    gl_FragColor.a = 1.0 - smoothstep(uFade.x, uFade.y, vDepth);
  }`;

/** Darken the sand close to each rock, where less light reaches. */
function bakeShade(footprints: readonly Footprint[]): THREE.DataTexture {
  const N = 512, cell = SHADE_SPAN / N;
  const shade = new Float32Array(N * N).fill(1);
  for (const f of footprints) {
    const reach = 0.12 + 0.55 * Math.min(f.rx, f.rz);
    const column = (x: number): number => clamp(Math.floor((x + SHADE_SPAN / 2) / cell), 0, N - 1);
    const row = (z: number): number => column(z - SHADE_Z);
    for (let j = row(f.z - f.rz - reach); j <= row(f.z + f.rz + reach); j++) {
      for (let i = column(f.x - f.rx - reach); i <= column(f.x + f.rx + reach); i++) {
        const dx = (i + 0.5) * cell - SHADE_SPAN / 2 - f.x, dz = (j + 0.5) * cell - SHADE_SPAN / 2 + SHADE_Z - f.z;
        const outside = (Math.hypot(dx / f.rx, dz / f.rz) - 0.8) * Math.min(f.rx, f.rz);
        shade[j * N + i] *= 0.45 + 0.55 * smoothstep(0, reach, outside);
      }
    }
  }
  const texture = new THREE.DataTexture(Uint8Array.from(shade, (s) => Math.round(s * 255)), N, N, THREE.RedFormat);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export function createSeabed(
  scene: THREE.Scene, water: Water, ripples: THREE.Texture, footprints: readonly Footprint[],
) {
  const own = {
    uSand: { value: new THREE.Color() },
    uSandDark: { value: new THREE.Color() },
    uCaustic: { value: new THREE.Color() },
    /** Soft pool of shade under Pip. xy: centre (world x, z); z: darkness; w: radius. */
    uShadow: { value: new THREE.Vector4(0, 0, 0, 1) },
    uLightDir: { value: SUN },
    /** Depths over which the far sand fades into the water. */
    uFade: { value: new THREE.Vector2(14, 40) },
    uRipples: { value: ripples },
    uShade: { value: bakeShade(footprints) },
  };
  const geometry = new THREE.PlaneGeometry(90, 90, 120, 120);
  geometry.rotateX(-Math.PI / 2);
  const material = new THREE.ShaderMaterial({
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights),
      ...water.uniforms,
      ...own,
    },
    vertexShader,
    fragmentShader,
    fog: true,
    lights: true,
    transparent: true,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.y = SAND_Y;
  mesh.receiveShadow = true;
  mesh.renderOrder = -1; // draw before other see-through things so fins never punch holes in it
  scene.add(mesh);

  return {
    /** Shade the sand under Pip. */
    shadow: own.uShadow.value,
    layout(view: View): void {
      own.uFade.value.set(view.camDist + 7, view.camDist + 32);
    },
    applyTheme(theme: Theme): void {
      theme.color(own.uSand.value, 'sand');
      theme.color(own.uSandDark.value, 'sandDark');
      theme.color(own.uCaustic.value, 'caustic');
    },
  };
}
