/** Kelp and seagrass. Every blade is an instance, bent by the current on the GPU. */
import * as THREE from 'three';
import { TAU } from '../core/math';
import { createRandom } from '../core/random';
import { instanced } from '../render/geometry';
import { patchShadow, patchSurface, type SurfacePatch, type Water } from '../render/water';
import type { Rocks } from './rocks';

type Colors = readonly [base: string, tip: string];

const GREEN: Colors = ['#1c5238', '#7fbf72'];
const LIME: Colors = ['#33622a', '#a9c95c'];
const KELP: Colors = ['#5a3b20', '#d0a559'];

/** x, z, height, width, colours */
type KelpSpec = readonly [number, number, number, number, Colors];

const KELPS: readonly KelpSpec[] = [
  [-4.1, -2.1, 3.4, 0.32, GREEN], [-4.6, -2.0, 2.6, 0.26, LIME], [-3.7, -2.5, 4.2, 0.3, KELP],
  [3.9, -2.4, 3.0, 0.3, LIME], [4.5, -2.2, 3.9, 0.34, GREEN], [-1.9, -6.8, 4.6, 0.36, KELP],
  [-0.9, -6.9, 3.6, 0.3, GREEN], [3.4, -7.8, 4.2, 0.34, LIME], [-6.4, -5.4, 4.0, 0.34, GREEN],
  [7.1, -5.8, 4.4, 0.36, KELP], [-3.0, 1.6, 1.7, 0.18, LIME], [3.0, 2.6, 1.5, 0.17, GREEN],
];

/** x, z, spread, blades */
type MeadowSpec = readonly [number, number, number, number];

const MEADOWS: readonly MeadowSpec[] = [
  [-3.1, -1.4, 0.9, 150], [-5.9, -1.2, 1.1, 150], [3.2, -3.4, 0.7, 110], [5.9, -3.2, 1.2, 160],
  [0.6, -7.4, 1.5, 170], [-4.2, -7.2, 1.8, 180], [5.2, -8.2, 1.8, 180], [-3.4, 1.3, 0.35, 55], [3.5, 1.9, 0.4, 60],
];

const bladePatch: SurfacePatch = {
  key: 'blade',
  vertexPars: /* glsl */ `
    attribute vec4 aRoot;   // x, y, z, phase
    attribute vec4 aShape;  // height, width, lean x, lean z
    attribute vec3 aBase;
    attribute vec3 aTip;
    varying vec3 vBlade;    // side -1..1, height 0..1, phase
    varying vec3 vTint;
    vec3 bladePoint(float side, float s) {
      float ph = aRoot.w, h = aShape.x, bend = s * sqrt(s);
      vec3 p = aRoot.xyz + vec3(0.0, s * h, 0.0);
      p.xz += aShape.zw * bend * h;
      float reach = min(h / 3.0, 1.2) * bend * uMotion;
      p.x += (sin(uTime * 0.9 + ph + s * 2.4) * 0.42 + sin(uTime * 0.37 + ph * 2.0) * 0.28) * reach;
      p.z += cos(uTime * 0.7 + ph + s * 2.0) * 0.25 * reach;
      float w = aShape.y * pow(max(sin(3.1416 * (0.03 + 0.97 * s)), 0.0), 0.6);
      float a = ph + s * 1.2 + sin(uTime * 0.5 + ph) * 0.3;
      float ruffle = side * side * sin(s * (9.0 + 3.0 * h) + ph * 3.0 + side * 1.2 + uTime * 1.2) * 0.17;
      float cup = (1.0 - side * side) * 0.1;
      return p + (vec3(cos(a), 0.0, sin(a)) * side * 0.5 + vec3(-sin(a), 0.0, cos(a)) * (ruffle + cup)) * w;
    }`,
  normal: /* glsl */ `
    vec3 across = bladePoint(position.x + 0.25, position.y) - bladePoint(position.x - 0.25, position.y);
    vec3 along = bladePoint(position.x, position.y + 0.02) - bladePoint(position.x, max(position.y - 0.02, 0.0));
    vec3 objectNormal = normalize(cross(across, along) + vec3(0.0, 1e-5, 0.0));
    vBlade = vec3(position.x, position.y, aRoot.w);
    vTint = mix(aBase, aTip, pow(position.y, 0.8));`,
  position: 'vec3 transformed = bladePoint(position.x, position.y);',
  fragmentPars: /* glsl */ `
    varying vec3 vBlade;
    varying vec3 vTint;`,
  color: /* glsl */ `
    float side = abs(vBlade.x);
    float rib = 1.0 - smoothstep(0.04, 0.12, side);
    float veins = sin((vBlade.y * 46.0 - side * 5.0) + vBlade.z) * 0.5 + 0.5;
    float mottle = sin(vBlade.y * 23.0 + vBlade.x * 4.0 + vBlade.z * 5.0) * sin(vBlade.y * 9.0 - vBlade.x * 3.0);
    diffuseColor.rgb = vTint * (0.8 + 0.16 * veins + 0.1 * mottle + 0.24 * smoothstep(0.75, 1.0, side));
    diffuseColor.rgb = mix(diffuseColor.rgb, vTint * 1.35, rib * 0.7);
    diffuseColor.rgb *= 0.55 + 0.45 * smoothstep(0.0, 0.3, vBlade.y);`,
  // Sunlight shining through the blade.
  glow: /* glsl */ `
    totalEmissiveRadiance += diffuseColor.rgb * uSunColor * (0.08 + 0.16 * vBlade.y) * (0.6 + 0.8 * causticLight(vWaterPos));`,
};

/** Collects blades, then draws them all in one call. */
class Blades {
  private readonly root: number[] = [];
  private readonly shape: number[] = [];
  private readonly base: number[] = [];
  private readonly tip: number[] = [];
  private readonly random = createRandom(611);

  add(x: number, y: number, z: number, height: number, width: number, lean: number, [base, tip]: Colors): void {
    const { rand, rr } = this.random;
    const angle = rand() * TAU, shade = rr(0.82, 1.12);
    this.root.push(x, y, z, rand() * TAU);
    this.shape.push(height, width, Math.cos(angle) * lean, Math.sin(angle) * lean);
    this.base.push(...new THREE.Color(base).multiplyScalar(shade).toArray());
    this.tip.push(...new THREE.Color(tip).multiplyScalar(shade).toArray());
  }

  mesh(columns: number, rows: number, material: THREE.Material): THREE.Mesh {
    const strip = new THREE.PlaneGeometry(2, 1, columns, rows).translate(0, 0.5, 0);
    const geometry = instanced(strip, this.root.length / 4, {
      aRoot: this.root, aShape: this.shape, aBase: this.base, aTip: this.tip,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    return mesh;
  }
}

export function createPlants(scene: THREE.Scene, water: Water, rocks: Rocks): void {
  const { rand, rr } = createRandom(612);
  const material = patchSurface(
    new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.55 }), water, bladePatch,
  );

  const kelp = new Blades();
  for (const [x, z, h, w, colors] of KELPS) {
    kelp.add(x, rocks.heightAt(x, z) - 0.12, z, h, w, 0.05, colors);
    for (let i = 0; i < 5; i++) {
      const bx = x + rr(-0.28, 0.28), bz = z + rr(-0.28, 0.28);
      kelp.add(bx, rocks.heightAt(bx, bz) - 0.12, bz, h * rr(0.4, 0.88), w * rr(0.5, 0.85), rr(0.08, 0.3), colors);
    }
  }
  // a hazy forest in the distance
  for (let i = 0; i < 70; i++) {
    const x = rr(-17, 17), z = rr(-17.5, -10.5);
    if (Math.abs(x) < 2.5 && rand() < 0.7) continue; // keep the middle open
    const colors = [GREEN, KELP, LIME][Math.floor(rand() * 3)];
    kelp.add(x, rocks.heightAt(x, z) - 0.1, z, rr(2.6, 6.2), rr(0.24, 0.42), rr(0, 0.14), colors);
  }
  const kelpMesh = kelp.mesh(4, 28, material);
  kelpMesh.castShadow = true;
  kelpMesh.customDepthMaterial = patchShadow(water, bladePatch);

  const grass = new Blades();
  for (const [x, z, spread, blades] of MEADOWS) {
    for (let i = 0; i < blades; i++) {
      const r = spread * Math.sqrt(rand()), a = rand() * TAU;
      const bx = x + Math.cos(a) * r * 1.3, bz = z + Math.sin(a) * r;
      const size = (1 - (0.5 * r) / spread) * rr(0.5, 1);
      grass.add(bx, rocks.heightAt(bx, bz) - 0.03, bz, 0.72 * size, 0.034, rr(0.1, 0.5), rand() < 0.7 ? GREEN : LIME);
    }
  }
  scene.add(kelpMesh, grass.mesh(1, 6, material));
}
