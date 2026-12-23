/** Rising bubbles: one Points cloud, each bubble drawn procedurally in the shader. */
import * as THREE from 'three';
import { TAU, smoothstep } from '../core/math';
import { rand, rr } from '../core/random';
import type { Water } from '../render/water';
import type { Theme } from '../theme';

const MAX = 220;
/** Bubbles fade out as they approach this height. */
const TOP = 7.5;

const vertexShader = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  uniform float uPixelsPerUnit;
  varying float vA;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSize * uPixelsPerUnit / max(-mv.z, 0.1);
    vA = aAlpha;
  }`;

const fragmentShader = /* glsl */ `
  uniform vec3 uColor;
  varying float vA;
  void main() {
    vec2 uv = gl_PointCoord * 2.0 - 1.0;
    float r = length(uv);
    if (r > 1.0 || vA <= 0.0) discard;
    float rim = smoothstep(0.6, 0.93, r) * (1.0 - smoothstep(0.93, 1.0, r));
    float hl = 1.0 - smoothstep(0.05, 0.27, length((uv - vec2(-0.36, -0.4)) * vec2(1.0, 1.35)));
    // light gathered on the far side, and a thin soap-film shimmer round the rim
    float bounce = smoothstep(0.55, 0.85, r) * (1.0 - smoothstep(0.85, 0.97, r)) * max(dot(uv / max(r, 0.01), vec2(0.62, 0.78)), 0.0);
    vec3 film = 0.5 + 0.5 * cos(6.2832 * (r * 1.4 + uv.y * 0.3 + vec3(0.0, 0.33, 0.67)));
    vec3 col = mix(uColor, uColor * (0.72 + 0.5 * film), rim * 0.7);
    float a = clamp(rim * 0.75 + hl + bounce * 0.6 + 0.08 * (1.0 - r), 0.0, 1.0);
    gl_FragColor = vec4(col, a * vA);
  }`;

interface Bubble {
  on: boolean;
  p: THREE.Vector3;
  v: THREE.Vector3;
  /** size */
  s: number;
  age: number;
  life: number;
  /** wobble phase */
  ph: number;
}

export function createBubbles(scene: THREE.Scene, water: Water) {
  const pos = new Float32Array(MAX * 3), size = new Float32Array(MAX), alpha = new Float32Array(MAX);
  const posAttr = new THREE.BufferAttribute(pos, 3);
  const sizeAttr = new THREE.BufferAttribute(size, 1);
  const alphaAttr = new THREE.BufferAttribute(alpha, 1);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', posAttr);
  geometry.setAttribute('aSize', sizeAttr);
  geometry.setAttribute('aAlpha', alphaAttr);

  const uniforms = { ...water.uniforms, uColor: { value: new THREE.Color() } };
  const material = new THREE.ShaderMaterial({
    uniforms, vertexShader, fragmentShader,
    transparent: true, depthWrite: false,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  scene.add(points);

  const pool: Bubble[] = Array.from({ length: MAX }, () => ({
    on: false, p: new THREE.Vector3(), v: new THREE.Vector3(), s: 0, age: 0, life: 0, ph: 0,
  }));
  let cursor = 0;

  /** Release a bubble at `p` (copied) with the given size and starting velocity. */
  function spawn(p: THREE.Vector3, s: number, vx: number, vy: number, vz: number): void {
    for (let k = 0; k < MAX; k++) {
      const i = (cursor + k) % MAX, b = pool[i];
      if (b.on) continue;
      b.on = true;
      b.p.copy(p);
      b.v.set(vx, vy, vz);
      b.s = s;
      b.age = 0;
      b.life = rr(5, 9);
      b.ph = rand() * TAU;
      cursor = (i + 1) % MAX;
      return;
    }
  }

  function update(dt: number): void {
    for (let i = 0; i < MAX; i++) {
      const b = pool[i];
      if (!b.on) {
        alpha[i] = 0;
        size[i] = 0;
        continue;
      }
      b.age += dt;
      b.v.y = Math.min(b.v.y + 1.1 * dt, 0.75 + b.s * 3);
      b.v.x *= Math.exp(-1.5 * dt);
      b.v.z *= Math.exp(-1.5 * dt);
      b.p.x += (b.v.x + Math.sin(b.age * 7 + b.ph) * 0.12) * dt;
      b.p.y += b.v.y * dt;
      b.p.z += (b.v.z + Math.cos(b.age * 6 + b.ph) * 0.08) * dt;
      if (b.age > b.life || b.p.y > TOP) {
        b.on = false;
        alpha[i] = 0;
        size[i] = 0;
        continue;
      }
      pos[i * 3] = b.p.x;
      pos[i * 3 + 1] = b.p.y;
      pos[i * 3 + 2] = b.p.z;
      size[i] = b.s * (1 + (0.15 * Math.min(b.age, 3)) / 3) * (1 + 0.06 * Math.sin(b.age * 12 + b.ph));
      alpha[i] =
        smoothstep(0, 0.15, b.age) *
        (1 - smoothstep(TOP - 2, TOP, b.p.y)) *
        (1 - smoothstep(b.life - 1, b.life, b.age));
    }
    posAttr.needsUpdate = true;
    sizeAttr.needsUpdate = true;
    alphaAttr.needsUpdate = true;
  }

  function applyTheme(theme: Theme): void {
    theme.color(uniforms.uColor.value, 'bubble');
  }

  return { spawn, update, applyTheme };
}

export type Bubbles = ReturnType<typeof createBubbles>;
