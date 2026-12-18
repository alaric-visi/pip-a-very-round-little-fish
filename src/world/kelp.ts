/** Kelp ribbons swaying in the current (vertices rewritten each frame). */
import * as THREE from 'three';
import { TAU } from '../core/math';
import { MOTION } from '../core/motion';
import { rand, rr } from '../core/random';
import { sandAt } from './seabed';

type Colors = readonly [base: string, tip: string];

const GREEN: Colors = ['#2e6b45', '#8fd27a'];
const LIME: Colors = ['#3c7a35', '#b2db63'];
const KELP: Colors = ['#6b4a2b', '#c99d55'];

/** x, z, height, width, colours */
type KelpSpec = readonly [number, number, number, number, Colors];

const KELPS: readonly KelpSpec[] = [
  [-4.1, -2.1, 3.4, 0.32, GREEN], [-4.6, -2.0, 2.6, 0.26, LIME], [-3.7, -2.5, 4.2, 0.3, KELP],
  [3.9, -2.4, 3.0, 0.3, LIME], [4.5, -2.2, 3.9, 0.34, GREEN], [-1.9, -6.8, 4.6, 0.36, KELP],
  [-0.9, -6.9, 3.6, 0.3, GREEN], [3.4, -7.8, 4.2, 0.34, LIME], [-6.4, -5.4, 4.0, 0.34, GREEN],
  [7.1, -5.8, 4.4, 0.36, KELP], [-3.0, 1.6, 2.0, 0.22, LIME], [3.0, 2.6, 1.7, 0.2, GREEN],
];

const SEGS = 28;

interface Strand {
  geo: THREE.BufferGeometry;
  pos: THREE.BufferAttribute;
  x: number;
  z: number;
  y0: number;
  h: number;
  w: number;
  /** phase */
  ph: number;
  /** twist along the length */
  tw: number;
}

export interface Kelp {
  update(t: number): void;
}

export function createKelp(scene: THREE.Scene): Kelp {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.7 });
  const strands: Strand[] = [];

  for (const [x, z, h, w, [c0, c1]] of KELPS) {
    const geo = new THREE.BufferGeometry();
    const pos = new THREE.BufferAttribute(new Float32Array((SEGS + 1) * 6), 3);
    const col = new Float32Array((SEGS + 1) * 6);
    const idx: number[] = [];
    const a = new THREE.Color(c0), b = new THREE.Color(c1), c = new THREE.Color();
    for (let i = 0; i <= SEGS; i++) {
      c.copy(a).lerp(b, Math.pow(i / SEGS, 0.8));
      col.set([c.r, c.g, c.b, c.r, c.g, c.b], i * 6);
      if (i < SEGS) {
        const q = i * 2;
        idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
      }
    }
    geo.setAttribute('position', pos);
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(idx);
    const mesh = new THREE.Mesh(geo, material);
    mesh.frustumCulled = false;
    scene.add(mesh);
    strands.push({ geo, pos, x, z, y0: sandAt(x, z) - 0.05, h, w, ph: rand() * TAU, tw: rr(0.6, 1.6) });
  }

  function update(t: number): void {
    for (const k of strands) {
      const p = k.pos;
      for (let i = 0; i <= SEGS; i++) {
        const s = i / SEGS, bend = Math.pow(s, 1.5);
        const sx = (Math.sin(t * 0.9 + k.ph + s * 2.4) * 0.42 + Math.sin(t * 0.37 + k.ph * 2) * 0.28) * bend * MOTION;
        const sz = Math.cos(t * 0.7 + k.ph + s * 2) * 0.25 * bend * MOTION;
        const w = k.w * Math.pow(Math.max(Math.sin(Math.PI * (0.1 + 0.9 * s)), 0), 0.6) * (1 + 0.12 * Math.sin(s * 15 + k.ph));
        const ang = k.ph + s * k.tw + Math.sin(t * 0.5 + k.ph) * 0.3;
        const dx = Math.cos(ang) * w * 0.5, dz = Math.sin(ang) * w * 0.5;
        const cx = k.x + sx, cy = k.y0 + s * k.h, cz = k.z + sz;
        p.setXYZ(i * 2, cx - dx, cy, cz - dz);
        p.setXYZ(i * 2 + 1, cx + dx, cy, cz + dz);
      }
      p.needsUpdate = true;
      k.geo.computeVertexNormals();
    }
  }

  return { update };
}
