/** Slanting shafts of sunlight that slowly breathe and sway. */
import * as THREE from 'three';
import { TAU } from '../core/math';
import { MOTION } from '../core/motion';
import { rand, rr } from '../core/random';
import { paintRay } from '../render/textures';

interface Ray {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  /** base opacity */
  base: number;
  /** phase */
  ph: number;
  /** pulse speed */
  sp: number;
  /** resting tilt */
  rot: number;
}

export interface SunRays {
  /** Pulse and sway the rays, tinted `color` and scaled by `intensity`. */
  update(t: number, color: THREE.Color, intensity: number): void;
}

export function createSunRays(scene: THREE.Scene): SunRays {
  const texture = paintRay();
  const rays: Ray[] = [];
  for (let i = 0; i < 7; i++) {
    const material = new THREE.MeshBasicMaterial({
      map: texture, color: 0xffffff, transparent: true, opacity: 0.1,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(rr(0.9, 2.4), 17), material);
    mesh.position.set(-8 + i * 2.6 + rr(-0.8, 0.8), 3.6, rr(-9, -3));
    mesh.rotation.z = 0.3 + rr(-0.05, 0.05);
    scene.add(mesh);
    rays.push({ mesh, material, base: rr(0.07, 0.16), ph: rand() * TAU, sp: rr(0.25, 0.6), rot: mesh.rotation.z });
  }

  function update(t: number, color: THREE.Color, intensity: number): void {
    for (const r of rays) {
      r.material.color.copy(color);
      r.material.opacity = r.base * intensity * (0.6 + 0.4 * Math.sin(t * r.sp + r.ph));
      r.mesh.rotation.z = r.rot + Math.sin(t * 0.15 + r.ph) * 0.03 * MOTION;
    }
  }

  return { update };
}
