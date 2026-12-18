/** Little vents in the sand that burp out bursts of bubbles now and then. */
import * as THREE from 'three';
import { rand, rr } from '../core/random';
import type { Bubbles } from './bubbles';
import { sandAt } from './seabed';

interface Vent {
  x: number;
  y: number;
  z: number;
  /** seconds until the next event */
  t: number;
  /** bubbles left in the current burst */
  burst: number;
}

export interface Vents {
  update(dt: number): void;
}

export function createVents(bubbles: Bubbles): Vents {
  const vents: Vent[] = [
    { x: -3.9, z: -2.0, t: 1.0 },
    { x: 4.1, z: -2.6, t: 3.0 },
  ].map((v) => ({ ...v, y: sandAt(v.x, v.z) + 0.05, burst: 0 }));
  const tmp = new THREE.Vector3();

  function update(dt: number): void {
    for (const v of vents) {
      v.t -= dt;
      if (v.t > 0) continue;
      if (v.burst > 0) {
        bubbles.spawn(tmp.set(v.x + rr(-0.05, 0.05), v.y, v.z + rr(-0.05, 0.05)), rr(0.035, 0.08), 0, 0.2, 0);
        v.burst--;
        v.t = rr(0.06, 0.18);
      } else {
        v.burst = 4 + Math.floor(rand() * 7);
        v.t = rr(2.5, 6);
      }
    }
  }

  return { update };
}
