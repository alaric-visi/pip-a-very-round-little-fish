/** Lumpy, mossy rocks resting on the sand. */
import * as THREE from 'three';
import { TAU, smoothstep } from '../core/math';
import { rr } from '../core/random';
import { sandAt } from './seabed';

/** x, z, radius, scale x, scale y, scale z */
type RockSpec = readonly [number, number, number, number, number, number];

const ROCKS: readonly RockSpec[] = [
  [-4.6, -2.8, 1.1, 1.4, 0.75, 1.1], [-3.3, -3.7, 0.55, 1.2, 0.8, 1], [4.4, -3.0, 0.9, 1.3, 0.8, 1],
  [5.5, -2.1, 0.45, 1.2, 0.75, 1.1], [-1.4, -7.6, 1.4, 1.5, 0.7, 1.2], [2.8, -8.6, 1.0, 1.3, 0.8, 1],
  [-7.0, -6.2, 1.2, 1.3, 0.8, 1.1], [7.6, -6.6, 1.3, 1.2, 0.85, 1],
  [-2.6, 0.8, 0.22, 1.3, 0.7, 1], [2.3, 0.4, 0.28, 1.2, 0.7, 1.1], [3.1, 1.2, 0.16, 1.2, 0.8, 1],
  [-1.4, 3.4, 0.3, 1.3, 0.7, 1], [1.2, 4.6, 0.36, 1.2, 0.7, 1.2], [-3.2, 5.3, 0.42, 1.3, 0.75, 1],
];

/** Average the normals of vertices that share a position (hides sphere seams). */
function weldNormals(geo: THREE.BufferGeometry): void {
  const pos = geo.getAttribute('position');
  const nrm = geo.getAttribute('normal');
  const groups = new Map<string, { n: THREE.Vector3; idx: number[] }>();
  for (let i = 0; i < pos.count; i++) {
    const k = `${pos.getX(i).toFixed(3)},${pos.getY(i).toFixed(3)},${pos.getZ(i).toFixed(3)}`;
    let e = groups.get(k);
    if (!e) {
      e = { n: new THREE.Vector3(), idx: [] };
      groups.set(k, e);
    }
    e.n.x += nrm.getX(i);
    e.n.y += nrm.getY(i);
    e.n.z += nrm.getZ(i);
    e.idx.push(i);
  }
  groups.forEach((e) => {
    e.n.normalize();
    e.idx.forEach((i) => nrm.setXYZ(i, e.n.x, e.n.y, e.n.z));
  });
  nrm.needsUpdate = true;
}

interface RockPalette {
  base: THREE.Color;
  dark: THREE.Color;
  moss: THREE.Color;
}

function rockGeometry(r: number, s: number, palette: RockPalette): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(r, 36, 26);
  const pos = geo.getAttribute('position');
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    const n =
      Math.sin(v.x * 2.1 + s) * Math.cos(v.y * 2.7 - s * 0.7) * 0.5 +
      Math.sin(v.z * 3.3 + v.x * 1.7 + s * 1.3) * 0.3 +
      Math.sin((v.x + v.y + v.z) * 6 + s) * 0.06;
    v.multiplyScalar(r * (1 + 0.2 * n));
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  weldNormals(geo);

  // darker underneath, mossy on top
  const nrm = geo.getAttribute('normal');
  const cols = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const ny = nrm.getY(i);
    c.copy(palette.base)
      .lerp(palette.dark, smoothstep(0.2, -0.6, ny))
      .lerp(palette.moss, smoothstep(0.45, 0.95, ny) * 0.6);
    cols[i * 3] = c.r;
    cols[i * 3 + 1] = c.g;
    cols[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return geo;
}

export function createRocks(scene: THREE.Scene): void {
  const palette: RockPalette = {
    base: new THREE.Color('#7b8a8e'),
    dark: new THREE.Color('#4c5a63'),
    moss: new THREE.Color('#6f9150'),
  };
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
  ROCKS.forEach(([x, z, r, sx, sy, sz], i) => {
    const m = new THREE.Mesh(rockGeometry(r, i * 1.7 + 0.3, palette), material);
    m.scale.set(sx, sy, sz);
    m.rotation.y = rr(0, TAU);
    m.position.set(x, sandAt(x, z) + r * sy * 0.25, z);
    scene.add(m);
  });
}
