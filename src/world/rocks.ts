/** Chipped, mossy boulders resting on the sand, merged into one mesh. */
import * as THREE from 'three';
import { smoothstep } from '../core/math';
import { fbm3, noise3 } from '../core/noise';
import { createRandom } from '../core/random';
import { icosphere, merge } from '../render/geometry';
import { TRIPLANAR_GLSL } from '../render/surfaces';
import { patchSurface, type Water } from '../render/water';
import { sandAt } from './seabed';

/** x, z, radius, scale x, scale y, scale z */
type RockSpec = readonly [number, number, number, number, number, number];

const ROCKS: readonly RockSpec[] = [
  [-4.6, -2.8, 1.1, 1.4, 0.75, 1.1], [-3.3, -3.7, 0.55, 1.2, 0.8, 1], [4.4, -3.0, 0.9, 1.3, 0.8, 1],
  [5.5, -2.1, 0.45, 1.2, 0.75, 1.1], [-1.4, -7.6, 1.4, 1.5, 0.7, 1.2], [2.8, -8.6, 1.0, 1.3, 0.8, 1],
  [-7.0, -6.2, 1.2, 1.3, 0.8, 1.1], [7.6, -6.6, 1.3, 1.2, 0.85, 1],
  [-2.6, 0.8, 0.22, 1.3, 0.7, 1], [2.3, 0.4, 0.28, 1.2, 0.7, 1.1], [3.1, 1.2, 0.16, 1.2, 0.8, 1],
  [-1.4, 3.4, 0.3, 1.3, 0.7, 1], [1.2, 4.6, 0.36, 1.2, 0.7, 1.2], [-3.2, 5.3, 0.42, 1.3, 0.75, 1],
  // a hazy reef wall far behind the school of fish
  [-12.5, -19, 3.4, 1.5, 1.25, 1], [-5.5, -22, 2.6, 1.6, 0.9, 1], [4.5, -23, 2.8, 1.7, 0.8, 1],
  [11.5, -19, 3.6, 1.3, 1.35, 1], [19, -22, 4, 1.4, 1.1, 1], [-20, -22, 4, 1.4, 1.2, 1],
];

const detailFor = (radius: number): number => (radius > 2 ? 12 : radius > 0.5 ? 20 : 9);

/** Where a rock meets the sand. */
export interface Footprint {
  x: number;
  z: number;
  /** half-widths along x and z */
  rx: number;
  rz: number;
}

export interface Rocks {
  readonly footprints: readonly Footprint[];
  /** Height of the highest surface (rock or sand) at x, z. */
  heightAt(x: number, z: number): number;
}

/** Look up the top of a mesh at x, z, falling back to the sand. */
function heightMap(geometry: THREE.BufferGeometry): (x: number, z: number) => number {
  const CELL = 0.1;
  const key = (x: number, z: number): number => Math.round(x / CELL) * 4096 + Math.round(z / CELL);
  const tops = new Map<number, number>();
  const pos = geometry.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const k = key(pos.getX(i), pos.getZ(i));
    tops.set(k, Math.max(tops.get(k) ?? -Infinity, pos.getY(i)));
  }
  return (x, z) => Math.max(sandAt(x, z), tops.get(key(x, z)) ?? -Infinity);
}

export function createRocks(scene: THREE.Scene, water: Water, relief: THREE.Texture): Rocks {
  const random = createRandom(4021);
  const noise = noise3(random), lumps = fbm3(noise, 4);
  const v = new THREE.Vector3(), color = new THREE.Color();
  const base = new THREE.Color('#8b9493'), dark = new THREE.Color('#4a5560');

  /** A sphere with flat faces sliced off it, then roughened. */
  function boulder([x, z, r, sx, sy, sz]: RockSpec): THREE.BufferGeometry {
    const geo = icosphere(detailFor(r)), pos = geo.getAttribute('position');
    const seed = random.rr(0, 50);
    const cuts = Array.from({ length: 11 }, () => ({
      n: new THREE.Vector3(random.rr(-1, 1), random.rr(-0.5, 1), random.rr(-1, 1)).normalize(),
      d: random.rr(0.74, 0.95),
    }));
    const place = new THREE.Matrix4().compose(
      new THREE.Vector3(x, sandAt(x, z) + r * sy * 0.25, z),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), random.rr(-0.5, 0.5)),
      new THREE.Vector3(sx, sy, sz).multiplyScalar(r),
    );
    const shade = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      let radius = 1.04 + 0.16 * noise(v.x * 0.9 + seed, v.y * 0.9, v.z * 0.9);
      for (const c of cuts) {
        const facing = v.dot(c.n);
        if (facing > 0) radius = Math.min(radius, c.d / facing);
      }
      const rough = lumps(v.x * 2.2 + seed, v.y * 2.2, v.z * 2.2);
      radius += 0.055 * rough;
      color.copy(dark).lerp(base, smoothstep(-0.9, 0.7, v.y + rough * 0.4)).toArray(shade, i * 3);
      v.multiplyScalar(radius);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(shade, 3));
    geo.applyMatrix4(place);
    geo.computeVertexNormals();
    return geo;
  }

  const geometry = merge(ROCKS.map(boulder));
  const material = patchSurface(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), water, {
    key: 'rock',
    uniforms: { uRelief: { value: relief } },
    fragmentPars: `uniform sampler2D uRelief;\n${TRIPLANAR_GLSL}`,
    relief: /* glsl */ `
      vec3 wn = toWorld(normal);
      float up = wn.y;
      vec4 broad = texture2D(uRelief, vWaterPos.xz * 0.13 + vWaterPos.y * 0.09);
      vec4 rock = triplanar(uRelief, vWaterPos * 0.62, wn, 1.5);
      float moss = smoothstep(0.3, 0.75, up + (rock.a - 0.5) * 1.3 + (broad.a - 0.5) * 0.8);
      float crust = smoothstep(0.56, 0.62, broad.a + (rock.b - 0.5) * 0.12) * (1.0 - moss);
      vec3 mossColor = mix(vec3(0.22, 0.33, 0.16), vec3(0.48, 0.55, 0.27), rock.b);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.70, 0.42, 0.52), crust * 0.6);
      diffuseColor.rgb = mix(diffuseColor.rgb, mossColor, moss * 0.85);
      diffuseColor.rgb *= 0.5 + 0.95 * rock.b;
      normal = toView(wn);`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = mesh.receiveShadow = true;
  scene.add(mesh);

  return {
    footprints: ROCKS.map(([x, z, r, sx, , sz]) => ({ x, z, rx: r * sx, rz: r * sz })),
    heightAt: heightMap(geometry),
  };
}
