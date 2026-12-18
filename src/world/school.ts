/** A distant school of tiny fish circling behind the rocks. */
import * as THREE from 'three';
import { TAU } from '../core/math';
import { MOTION } from '../core/motion';
import { rand, rr } from '../core/random';

const COUNT = 9;

interface SmallFish {
  group: THREE.Group;
  tail: THREE.Group;
  /** offset from the school's centre */
  off: THREE.Vector3;
  /** how far behind the leader it swims */
  lag: number;
  /** phase */
  ph: number;
}

export interface School {
  update(t: number): void;
  setColor(color: THREE.Color): void;
}

export function createSchool(scene: THREE.Scene): School {
  const bodyMaterial = new THREE.MeshStandardMaterial({ color: '#3f86b3', roughness: 0.45, metalness: 0.15 });
  const tailMaterial = new THREE.MeshStandardMaterial({ color: '#3f86b3', roughness: 0.5, side: THREE.DoubleSide });
  const bodyGeometry = new THREE.SphereGeometry(1, 14, 10);
  const tailGeometry = new THREE.BufferGeometry();
  tailGeometry.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array([0, 0, 0, 0, 0.13, -0.2, 0, -0.13, -0.2]), 3),
  );
  tailGeometry.computeVertexNormals();

  const fish: SmallFish[] = [];
  for (let i = 0; i < COUNT; i++) {
    const group = new THREE.Group();
    const body = new THREE.Mesh(bodyGeometry, bodyMaterial);
    body.scale.set(0.085, 0.075, 0.26);
    group.add(body);
    const tail = new THREE.Group();
    tail.position.z = -0.22;
    tail.add(new THREE.Mesh(tailGeometry, tailMaterial));
    group.add(tail);
    scene.add(group);
    fish.push({
      group,
      tail,
      off: new THREE.Vector3(rr(-0.7, 0.7), rr(-0.45, 0.45), rr(-0.6, 0.6)),
      lag: i * 0.03 + rr(0, 0.02),
      ph: rand() * TAU,
    });
  }

  const look = new THREE.Vector3();

  function update(t: number): void {
    for (const f of fish) {
      const a = t * 0.11 * MOTION - f.lag;
      const x = 12.5 * Math.cos(a) + f.off.x;
      const z = -12 + 3.5 * Math.sin(a) + f.off.z;
      const y = 1.7 + 0.5 * Math.sin(a * 1.7) + f.off.y + Math.sin(t * 2 + f.ph) * 0.05;
      f.group.position.set(x, y, z);
      f.group.lookAt(look.set(x - 12.5 * Math.sin(a), y + 0.085 * Math.cos(a * 1.7), z + 3.5 * Math.cos(a)));
      f.tail.rotation.y = Math.sin(t * 11 + f.ph) * 0.45;
    }
  }

  function setColor(color: THREE.Color): void {
    bodyMaterial.color.copy(color);
    tailMaterial.color.copy(color);
  }

  return { update, setColor };
}
