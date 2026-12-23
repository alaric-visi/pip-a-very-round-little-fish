/** Drifts of pebbles across the sand. */
import * as THREE from 'three';
import { TAU } from '../core/math';
import { createRandom } from '../core/random';
import { icosphere } from '../render/geometry';
import { patchSurface, type Water } from '../render/water';
import { sandAt } from './seabed';

const COUNT = 420;

export function createPebbles(scene: THREE.Scene, water: Water): void {
  const { rand, rr } = createRandom(703);
  const material = patchSurface(new THREE.MeshStandardMaterial({ roughness: 0.75 }), water, { key: 'pebble' });
  const mesh = new THREE.InstancedMesh(icosphere(1), material, COUNT);
  mesh.geometry.computeVertexNormals();
  const palette = ['#a59a8c', '#7d8286', '#c9b596', '#8f7566', '#e2d7c3', '#6d7a7c'].map((c) => new THREE.Color(c));
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), scale = new THREE.Vector3(), m = new THREE.Matrix4();
  const euler = new THREE.Euler(), color = new THREE.Color();
  const drifts = Array.from({ length: 16 }, () => ({ x: rr(-8, 8), z: rr(-8, 2.5), spread: rr(0.3, 1.1) }));
  for (let i = 0; i < COUNT; i++) {
    const drift = drifts[Math.floor(rand() * drifts.length)];
    const r = drift.spread * rand(), a = rr(0, TAU), size = 0.018 + 0.075 * Math.pow(rand(), 3);
    const x = drift.x + Math.cos(a) * r * 1.6, z = drift.z + Math.sin(a) * r;
    p.set(x, sandAt(x, z) + size * 0.2, z);
    q.setFromEuler(euler.set(rr(-0.3, 0.3), rr(0, TAU), rr(-0.3, 0.3)));
    scale.set(size * rr(0.9, 1.5), size * rr(0.5, 0.8), size * rr(0.8, 1.1));
    mesh.setMatrixAt(i, m.compose(p, q, scale));
    mesh.setColorAt(i, color.copy(palette[Math.floor(rand() * palette.length)]).multiplyScalar(rr(0.9, 1.15)));
  }
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  scene.add(mesh);
}
