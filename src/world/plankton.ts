/** Drifting specks of plankton ("marine snow") that twinkle at night. Moved entirely on the GPU. */
import * as THREE from 'three';
import { createRandom } from '../core/random';
import type { Water } from '../render/water';
import type { Theme } from '../theme';
import { SAND_Y } from './seabed';

const COUNT = 1100;
/** Height of the column that specks sink through before wrapping to the top. */
const COLUMN = 10.3;

const vertexShader = /* glsl */ `
  attribute float aSize;
  attribute float aPh;
  uniform float uTime;
  uniform float uMotion;
  uniform float uPixelsPerUnit;
  uniform float uTwinkle;
  varying float vA;
  varying float vSoft;
  void main() {
    vec3 p = position;
    p.y = mod(p.y - uTime * (0.04 + 0.05 * aPh) * uMotion, ${COLUMN.toFixed(1)}) + ${SAND_Y.toFixed(1)};
    p.x += sin(uTime * 0.25 + aPh * 20.0) * 0.24 * uMotion;
    p.z += cos(uTime * 0.19 + aPh * 31.0) * 0.2 * uMotion;
    vec4 mv = viewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float d = max(-mv.z, 0.1);
    // specks close to the camera swell and soften, as if out of focus
    vSoft = 1.0 - smoothstep(2.0, 5.5, d);
    gl_PointSize = max(aSize * uPixelsPerUnit / d * (1.0 + vSoft), 1.0);
    float tw = mix(1.0, 0.3 + 0.7 * (0.5 + 0.5 * sin(uTime * (0.7 + aPh) + aPh * 40.0)), uTwinkle);
    vA = tw * (1.0 - smoothstep(14.0, 30.0, d)) * smoothstep(0.5, 2.0, d) * (1.0 - 0.7 * vSoft);
  }`;

const fragmentShader = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vA;
  varying float vSoft;
  void main() {
    vec2 uv = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(uv, uv);
    if (r2 > 1.0) discard;
    float disc = mix(exp(-r2 * 3.5), 0.6 * (1.0 - smoothstep(0.6, 1.0, r2)), vSoft);
    gl_FragColor = vec4(uColor, disc * vA * uOpacity);
  }`;

export function createPlankton(scene: THREE.Scene, water: Water) {
  const { rand, rr } = createRandom(1001);
  const position: number[] = [], size: number[] = [], phase: number[] = [];
  for (let i = 0; i < COUNT; i++) {
    position.push(rr(-16, 16), rr(0, COLUMN), rr(-16, 7));
    size.push(0.016 + 0.05 * rand() * rand());
    phase.push(rand());
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('aSize', new THREE.Float32BufferAttribute(size, 1));
  geometry.setAttribute('aPh', new THREE.Float32BufferAttribute(phase, 1));

  const uniforms = {
    ...water.uniforms,
    uColor: { value: new THREE.Color() },
    uOpacity: { value: 0.34 },
    uTwinkle: { value: 0 },
  };
  const points = new THREE.Points(geometry, new THREE.ShaderMaterial({
    uniforms, vertexShader, fragmentShader,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  points.frustumCulled = false;
  scene.add(points);

  return {
    applyTheme(theme: Theme): void {
      theme.color(uniforms.uColor.value, 'snow');
      uniforms.uOpacity.value = theme.number('snowI');
      uniforms.uTwinkle.value = theme.number('twinkle');
    },
  };
}
