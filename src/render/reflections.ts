/** Blurred underwater surroundings, for reflections in Pip's skin and eyes. */
import * as THREE from 'three';
import { SUN } from './water';

const vertexShader = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

const fragmentShader = /* glsl */ `
  uniform vec3 uSunDir;
  varying vec3 vDir;
  void main() {
    vec3 d = normalize(vDir);
    vec3 water = mix(vec3(0.20, 0.52, 0.62), vec3(0.72, 0.97, 1.0), smoothstep(-0.05, 0.75, d.y));
    vec3 col = mix(vec3(0.66, 0.55, 0.36), water, smoothstep(-0.25, 0.02, d.y));
    float window = smoothstep(0.8, 0.96, dot(d, uSunDir));
    float bars = 0.75 + 0.25 * sin(d.x * 24.0 + sin(d.z * 17.0) * 2.0);
    gl_FragColor = vec4(col * 0.8 + window * bars * vec3(3.2, 3.1, 2.8), 1.0);
  }`;

export function createReflections(renderer: THREE.WebGLRenderer): THREE.Texture {
  const geometry = new THREE.SphereGeometry(10, 32, 20);
  const material = new THREE.ShaderMaterial({
    vertexShader, fragmentShader, side: THREE.BackSide, uniforms: { uSunDir: { value: SUN } },
  });
  const surroundings = new THREE.Scene().add(new THREE.Mesh(geometry, material));
  const generator = new THREE.PMREMGenerator(renderer);
  const { texture } = generator.fromScene(surroundings, 0.015);
  generator.dispose();
  geometry.dispose();
  material.dispose();
  return texture;
}
