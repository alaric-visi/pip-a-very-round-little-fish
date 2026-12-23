/** Helpers for building models out of code. */
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { TAU } from '../core/math';

/** One point on a surface. `glow` is how much it lights up at night, 0..1. */
export interface Sample {
  p: THREE.Vector3;
  color: THREE.Color;
  glow: number;
}

/**
 * A surface wrapped round an axis: tubes, domes, shells, fish. `sample` places
 * the point at `t` (0 = base, 1 = tip) and `angle`. Run domes from rim to
 * centre so they face outward. The two ends are left open.
 */
export function wrapSurface(
  rings: number, sides: number, sample: (t: number, angle: number, out: Sample) => void,
): THREE.BufferGeometry {
  const count = (rings + 1) * sides;
  const position = new Float32Array(count * 3), color = new Float32Array(count * 3), glow = new Float32Array(count);
  const index: number[] = [];
  const out: Sample = { p: new THREE.Vector3(), color: new THREE.Color(1, 1, 1), glow: 0 };
  for (let i = 0; i <= rings; i++) {
    for (let j = 0; j < sides; j++) {
      const k = i * sides + j;
      sample(i / rings, (j / sides) * TAU, out);
      out.p.toArray(position, k * 3);
      out.color.toArray(color, k * 3);
      glow[k] = out.glow;
      if (i < rings) {
        const next = i * sides + ((j + 1) % sides);
        index.push(k, k + sides, next, next, k + sides, next + sides);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
  geometry.setAttribute('glow', new THREE.BufferAttribute(glow, 1));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

export function merge(geometries: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(geometries);
  if (!merged) throw new Error('Geometries to merge must have the same attributes');
  for (const g of geometries) g.dispose();
  return merged;
}

const icospheres = new Map<number, THREE.BufferGeometry>();

/** A unit sphere with evenly spread, shared vertices: no poles and no seam. */
export function icosphere(detail: number): THREE.BufferGeometry {
  let sphere = icospheres.get(detail);
  if (!sphere) {
    const raw = new THREE.IcosahedronGeometry(1, detail);
    raw.deleteAttribute('uv');
    raw.deleteAttribute('normal');
    sphere = mergeVertices(raw);
    icospheres.set(detail, sphere);
  }
  return sphere.clone();
}

/** Draw `base` once per instance, with per-instance attributes given as flat arrays. */
export function instanced(
  base: THREE.BufferGeometry, count: number, attributes: Record<string, readonly number[]>,
): THREE.InstancedBufferGeometry {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setIndex(base.getIndex());
  for (const [name, attribute] of Object.entries(base.attributes)) geometry.setAttribute(name, attribute);
  for (const [name, data] of Object.entries(attributes)) {
    geometry.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(data), data.length / count));
  }
  geometry.instanceCount = count;
  return geometry;
}
