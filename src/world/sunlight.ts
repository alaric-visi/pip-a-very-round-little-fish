/** Light in the water itself: slanting shafts, and the rippling surface far above. */
import * as THREE from 'three';
import { TAU } from '../core/math';
import { createRandom } from '../core/random';
import { instanced } from '../render/geometry';
import type { Water } from '../render/water';
import type { Theme } from '../theme';

const SHAFTS = 8;

const shaftVertex = /* glsl */ `
  attribute vec4 aShaft;  // x, z, width, tilt
  attribute vec4 aPulse;  // strength, phase, speed, seed
  uniform float uTime;
  uniform float uMotion;
  varying vec2 vUv2;
  varying vec2 vPulse;
  void main() {
    vUv2 = uv;
    vPulse = vec2(aPulse.x * (0.6 + 0.4 * sin(uTime * aPulse.z + aPulse.y)), aPulse.w);
    float tilt = aShaft.w + sin(uTime * 0.15 + aPulse.y) * 0.03 * uMotion;
    vec2 p = vec2(position.x * aShaft.z, position.y * 17.0);
    p = mat2(cos(tilt), sin(tilt), -sin(tilt), cos(tilt)) * p;
    gl_Position = projectionMatrix * viewMatrix * vec4(p.x + aShaft.x, p.y + 3.6, aShaft.y, 1.0);
  }`;

/** Shafts are striped by the same caustics that light the sand. */
const shaftFragment = /* glsl */ `
  uniform sampler2D uCausticMap;
  uniform vec3 uColor;
  uniform float uStrength;
  uniform float uTime;
  varying vec2 vUv2;
  varying vec2 vPulse;
  void main() {
    float u = vUv2.x * 2.0 - 1.0, v = 1.0 - vUv2.y;
    float beam = exp(-u * u * 4.5) * (1.0 - smoothstep(0.8, 1.0, abs(u)));
    float fall = pow(1.0 - v, 1.6) * smoothstep(0.0, 0.08, v);
    float streak = texture2D(uCausticMap, vec2(vUv2.x * 0.42 + vPulse.y, vPulse.y * 7.0 + v * 0.035 + uTime * 0.006)).r;
    gl_FragColor = vec4(uColor, beam * fall * vPulse.x * (0.35 + 2.6 * streak) * uStrength);
  }`;

const surfaceVertex = /* glsl */ `
  varying vec3 vPos;
  void main() {
    vPos = position;
    gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
  }`;

const surfaceFragment = /* glsl */ `
  uniform sampler2D uCausticMap;
  uniform vec3 uColor;
  uniform float uStrength;
  varying vec3 vPos;
  void main() {
    float a = texture2D(uCausticMap, vPos.xz * vec2(0.055, 0.075)).r;
    float b = texture2D(uCausticMap, vPos.zx * vec2(0.031, 0.026) + 0.4).r;
    float distance = -vPos.z;
    float fade = smoothstep(12.0, 20.0, distance) * (1.0 - smoothstep(26.0, 58.0, distance));
    float sun = exp(-pow((vPos.x + distance * 0.3) / 13.0, 2.0));
    gl_FragColor = vec4(uColor, smoothstep(0.12, 0.75, a * 0.6 + b * 0.7) * fade * (0.18 + 0.45 * sun) * uStrength);
  }`;

export function createSunlight(scene: THREE.Scene, water: Water) {
  const { rr } = createRandom(901);
  const uniforms = { ...water.uniforms, uColor: { value: new THREE.Color() }, uStrength: { value: 1 } };
  const glowing = (vertexShader: string, fragmentShader: string): THREE.ShaderMaterial => new THREE.ShaderMaterial({
    uniforms, vertexShader, fragmentShader,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });

  const shaft: number[] = [], pulse: number[] = [];
  for (let i = 0; i < SHAFTS; i++) {
    shaft.push(-8.5 + i * 2.4 + rr(-0.8, 0.8), rr(-9, -3), rr(1.4, 3.4), 0.3 + rr(-0.05, 0.05));
    pulse.push(rr(0.08, 0.17), rr(0, TAU), rr(0.25, 0.6), rr(0, 1));
  }
  const shafts = new THREE.Mesh(
    instanced(new THREE.PlaneGeometry(1, 1), SHAFTS, { aShaft: shaft, aPulse: pulse }),
    glowing(shaftVertex, shaftFragment),
  );

  const surface = new THREE.Mesh(
    new THREE.PlaneGeometry(90, 48).rotateX(Math.PI / 2).translate(0, 8.5, -35),
    glowing(surfaceVertex, surfaceFragment),
  );
  for (const mesh of [surface, shafts]) {
    mesh.frustumCulled = false;
    scene.add(mesh);
  }
  surface.renderOrder = -2; // behind everything else see-through

  return {
    applyTheme(theme: Theme): void {
      theme.color(uniforms.uColor.value, 'ray');
      uniforms.uStrength.value = theme.number('rayI');
    },
  };
}
