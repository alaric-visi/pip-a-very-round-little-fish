/** Food flakes: dropped into the water, they sink, settle on the sand and fade. */
import * as THREE from 'three';
import { TAU, clamp, smoothstep } from '../core/math';
import { rand, rr } from '../core/random';
import type { View } from '../view';
import type { Bubbles } from './bubbles';
import { sandAt } from './seabed';

/** Older flakes are removed once there are this many. */
const MAX_FLAKES = 10;
/** How close Pip's mouth must get to eat a flake. */
const BITE_RADIUS = 0.4;

export interface Flake {
  mesh: THREE.Mesh;
  /** age in seconds */
  t: number;
  /** drift phase */
  ph: number;
  spin: number;
  landed: boolean;
  /** age when it landed */
  landT: number;
}

export interface Food {
  /** Drop a small handful of flakes near `p`, kept inside the visible water. */
  drop(p: THREE.Vector3): void;
  /** The flake closest to `to`, or null if there are none. */
  nearest(to: THREE.Vector3): Flake | null;
  /**
   * Sink, settle and fade the flakes. When `canEat` is true, any flake within
   * reach of `mouth` is removed and `onEat` is called once for it.
   */
  update(dt: number, mouth: THREE.Vector3, canEat: boolean, onEat: () => void): void;
}

export function createFood(scene: THREE.Scene, bubbles: Bubbles, view: View): Food {
  const flakes: Flake[] = [];
  const geometry = new THREE.DodecahedronGeometry(0.08, 0);
  geometry.scale(1.1, 0.45, 0.9);
  const materials = ['#ff7a3d', '#ffb23f', '#8fd14f', '#ff5e7a'].map(
    (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, flatShading: true }),
  );
  const tmp = new THREE.Vector3();

  function drop(p: THREE.Vector3): void {
    const x = clamp(p.x, -view.halfW + 0.35, view.halfW - 0.35);
    const y = clamp(p.y, sandAt(x, p.z) + 0.4, view.top - 0.35);
    const n = 1 + (rand() < 0.55 ? 1 : 0) + (rand() < 0.3 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const oldest = flakes.length >= MAX_FLAKES ? flakes.shift() : undefined;
      if (oldest) scene.remove(oldest.mesh);
      const m = new THREE.Mesh(geometry, materials[Math.floor(rand() * materials.length)]);
      m.position.set(x + rr(-0.18, 0.18), y + rr(-0.1, 0.1), p.z + rr(-0.15, 0.15));
      m.rotation.set(rand() * TAU, rand() * TAU, rand() * TAU);
      m.scale.setScalar(0.001);
      m.castShadow = true;
      scene.add(m);
      flakes.push({ mesh: m, t: 0, ph: rand() * TAU, spin: rr(-2, 2), landed: false, landT: 0 });
    }
    for (let i = 0; i < 3; i++) bubbles.spawn(tmp.set(x + rr(-0.1, 0.1), y, p.z), rr(0.04, 0.07), 0, 0.3, 0);
  }

  function nearest(to: THREE.Vector3): Flake | null {
    let best: Flake | null = null, bd = Infinity;
    for (const f of flakes) {
      const d = f.mesh.position.distanceToSquared(to);
      if (d < bd) {
        bd = d;
        best = f;
      }
    }
    return best;
  }

  function update(dt: number, mouth: THREE.Vector3, canEat: boolean, onEat: () => void): void {
    for (let i = flakes.length - 1; i >= 0; i--) {
      const f = flakes[i], m = f.mesh;
      f.t += dt;
      let fade = 1;
      if (!f.landed) {
        m.position.y -= 0.24 * dt;
        m.position.x += Math.sin(f.t * 2.2 + f.ph) * 0.14 * dt;
        m.rotation.x += f.spin * dt;
        m.rotation.z += f.spin * 0.6 * dt;
        const floor = sandAt(m.position.x, m.position.z) + 0.06;
        if (m.position.y <= floor) {
          m.position.y = floor;
          f.landed = true;
          f.landT = f.t;
        }
      } else {
        fade = 1 - smoothstep(10, 13, f.t - f.landT);
        if (fade <= 0) {
          scene.remove(m);
          flakes.splice(i, 1);
          continue;
        }
      }
      m.scale.setScalar(Math.max(0.001, smoothstep(0, 0.25, f.t) * fade));
      if (canEat && mouth.distanceTo(m.position) < BITE_RADIUS) {
        scene.remove(m);
        flakes.splice(i, 1);
        onEat();
      }
    }
  }

  return { drop, nearest, update };
}
