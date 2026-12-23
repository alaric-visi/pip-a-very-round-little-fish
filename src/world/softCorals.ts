/** The soft parts of the reef that sway in the current: sea fans and anemones. */
import * as THREE from 'three';
import { TAU } from '../core/math';
import { createRandom, type Random } from '../core/random';
import { canvasTexture, makeCanvas } from '../render/canvas';
import { instanced, merge, wrapSurface } from '../render/geometry';
import { patchShadow, patchSurface, type SurfacePatch, type Water } from '../render/water';
import type { Rocks } from './rocks';

/** x, z, size, colour */
type FanSpec = readonly [number, number, number, string];

const FANS: readonly FanSpec[] = [
  [-5.1, -3.75, 1.6, '#a23a8c'], [5.0, -4.1, 1.7, '#d9563a'], [-0.35, -7.0, 1.5, '#c9478f'],
  [7.0, -7.2, 1.9, '#8f4bb5'], [-7.7, -5.4, 1.8, '#d96a3f'],
];

/** x, z, size, colour, tip colour */
type AnemoneSpec = readonly [number, number, number, string, string];

const ANEMONES: readonly AnemoneSpec[] = [
  [-3.55, -1.75, 0.36, '#c06a9c', '#ffd0ee'], [4.0, -2.0, 0.32, '#6f9f5e', '#e2ffb8'],
  [1.1, -6.6, 0.5, '#c77a4a', '#ffe6c4'], [-6.3, -4.6, 0.5, '#8f72c9', '#e5dcff'],
];

/** Lacy branching silhouette, painted once and shared by every sea fan. */
function paintFan({ rand, rr }: Random): THREE.CanvasTexture {
  const N = 512, { canvas, g } = makeCanvas(N, N);
  g.strokeStyle = '#ffffff';
  g.lineCap = 'round';
  function grow(x: number, y: number, angle: number, length: number, width: number): void {
    const x2 = x + Math.cos(angle) * length, y2 = y + Math.sin(angle) * length;
    g.lineWidth = width;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo((x + x2) / 2 + rr(-6, 6), (y + y2) / 2, x2, y2);
    g.stroke();
    if (Math.hypot(x2 - N / 2, y2 - N * 0.52) > N * 0.42 || width < 3.4) return;
    const trunk = width > 12, forks = trunk ? 6 : rand() < 0.86 ? 2 : 1;
    for (let i = 0; i < forks; i++) {
      const spread = forks === 1 ? 0 : (i / (forks - 1) - 0.5) * (trunk ? 2.1 : 0.7);
      grow(x2, y2, angle + spread + rr(-0.1, 0.1), length * rr(0.78, 0.98), width * (trunk ? 0.62 : 0.86));
    }
  }
  grow(N / 2, N, -Math.PI / 2, 66, 15);
  return canvasTexture(canvas, 4);
}

const fanPatch: SurfacePatch = {
  key: 'fan',
  vertexPars: 'attribute vec4 aRoot;\nattribute vec2 aFan;\nvarying vec3 vTint;\nattribute vec3 aTint;',
  normal: 'vec3 objectNormal = vec3(sin(aFan.y), 0.25, cos(aFan.y));\nvTint = aTint;',
  position: /* glsl */ `
    float lift = position.y;
    float wave = sin(uTime * 0.8 + aRoot.w + lift * 1.5) * 0.12 * lift * lift * uMotion;
    float cup = (position.x * position.x * 0.7 + 0.06 * sin(position.x * 9.0 + lift * 6.0)) * lift + wave;
    vec3 transformed = aRoot.xyz + aFan.x * (
      vec3(cos(aFan.y), 0.0, -sin(aFan.y)) * position.x + vec3(0.0, lift, 0.0) + vec3(sin(aFan.y), 0.0, cos(aFan.y)) * cup);`,
  fragmentPars: 'varying vec3 vTint;',
  color: 'diffuseColor.rgb = vTint * (0.7 + 0.5 * vMapUv.y);',
  glow: 'totalEmissiveRadiance += vTint * (uSunColor * 0.16 + uGlow * 0.4 * vMapUv.y);',
};

function createFans(water: Water, rocks: Rocks, random: Random): THREE.Mesh {
  const geometry = instanced(new THREE.PlaneGeometry(1, 1, 10, 10).translate(0, 0.5, 0), FANS.length, {
    aRoot: FANS.flatMap(([x, z]) => [x, rocks.heightAt(x, z) - 0.06, z, random.rr(0, TAU)]),
    aFan: FANS.flatMap(([, , size]) => [size, random.rr(-0.5, 0.5)]),
    aTint: FANS.flatMap(([, , , color]) => new THREE.Color(color).toArray()),
  });
  const mesh = new THREE.Mesh(geometry, patchSurface(
    new THREE.MeshStandardMaterial({ map: paintFan(random), alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.8 }),
    water, fanPatch,
  ));
  mesh.customDepthMaterial = patchShadow(water, fanPatch);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

const tentaclePatch: SurfacePatch = {
  key: 'tentacle',
  vertexPars: /* glsl */ `
    attribute vec4 aRoot;   // x, y, z, phase
    attribute vec4 aReach;  // direction and length, thickness
    attribute vec3 aBase;
    attribute vec3 aTip;
    varying vec4 vTint;     // colour, height along the tentacle`,
  normal: /* glsl */ `
    vec3 objectNormal = normalize(vec3(position.x, 0.15, position.z));
    vTint = vec4(mix(aBase, aTip, smoothstep(0.55, 0.95, position.y)), position.y);`,
  position: /* glsl */ `
    float s = position.y, size = length(aReach.xyz);
    vec3 transformed = aRoot.xyz + aReach.xyz * s + vec3(0.0, size * 0.35 * s * s, 0.0);
    transformed.x += (sin(uTime * 1.1 + aRoot.w + s * 2.6) * 0.3 + sin(uTime * 0.45) * 0.2) * size * s * s * uMotion;
    transformed.z += cos(uTime * 0.9 + aRoot.w * 1.7 + s * 2.0) * 0.28 * size * s * s * uMotion;
    float cap = max(s - 0.82, 0.0) / 0.18;
    transformed.xz += position.xz * aReach.w * (mix(1.0, 0.55, s) + 0.45 * smoothstep(0.7, 0.88, s)) * sqrt(max(1.0 - cap * cap, 0.0));`,
  fragmentPars: 'varying vec4 vTint;',
  color: 'diffuseColor.rgb = vTint.rgb * (0.6 + 0.4 * vTint.a);',
  glow: `totalEmissiveRadiance += vTint.rgb * (uSunColor * 0.14 + uGlow * 0.9 * smoothstep(0.7, 0.95, vTint.a));`,
};

function createTentacles(water: Water, rocks: Rocks, { rr }: Random): THREE.Mesh {
  const PER = 80;
  const root: number[] = [], reach: number[] = [], base: number[] = [], tip: number[] = [];
  for (const [x, z, size, body, end] of ANEMONES) {
    const y = rocks.heightAt(x, z) + size * 0.36;
    const bodyColor = new THREE.Color(body), tipColor = new THREE.Color(end);
    for (let i = 0; i < PER; i++) {
      const out = Math.sqrt((i + 0.5) / PER), a = i * 2.39996;
      root.push(x + Math.cos(a) * out * size * 0.4, y - out * size * 0.06, z + Math.sin(a) * out * size * 0.4, rr(0, TAU));
      const length = size * rr(0.75, 1.1), lean = out * 0.95;
      reach.push(Math.cos(a) * lean * length, (1.05 - out * 0.75) * length, Math.sin(a) * lean * length, size * 0.052);
      base.push(...bodyColor.toArray());
      tip.push(...tipColor.toArray());
    }
  }
  const tube = new THREE.CylinderGeometry(1, 1, 1, 6, 11, true).translate(0, 0.5, 0);
  const mesh = new THREE.Mesh(
    instanced(tube, root.length / 4, { aRoot: root, aReach: reach, aBase: base, aTip: tip }),
    patchSurface(new THREE.MeshStandardMaterial({ roughness: 0.4 }), water, tentaclePatch),
  );
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

/** The stubby columns that tentacles grow from. */
function createColumns(water: Water, rocks: Rocks): THREE.Mesh {
  const columns = ANEMONES.map(([x, z, size, body]) => {
    const color = new THREE.Color(body), y = rocks.heightAt(x, z);
    return wrapSurface(8, 20, (t, angle, o) => {
      const r = size * (t < 0.6 ? 0.42 + 0.1 * Math.cos(t * 9) : 0.44 * (1 - (t - 0.6) / 0.4));
      o.p.set(x + Math.cos(angle) * r, y + size * Math.min(t / 0.6, 1) * 0.45 - 0.05, z + Math.sin(angle) * r);
      o.color.copy(color).multiplyScalar(0.55 + 0.15 * Math.cos(angle * 10));
      o.glow = 0;
    });
  });
  const mesh = new THREE.Mesh(merge(columns), patchSurface(
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }), water, { key: 'column' },
  ));
  mesh.receiveShadow = true;
  return mesh;
}

export function createSoftCorals(scene: THREE.Scene, water: Water, rocks: Rocks): void {
  const random = createRandom(702);
  scene.add(createFans(water, rocks, random), createColumns(water, rocks), createTentacles(water, rocks, random));
}
